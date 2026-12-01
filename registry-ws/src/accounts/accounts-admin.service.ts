import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Types } from 'mongoose';
import type { FilterQuery, Model } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { Account, ACCOUNT_MODEL, Entry, ENTRY_MODEL, Session, SESSION_MODEL } from '../models';
import { Actor, can } from '../permissions/permissions';
import { AuditLog, JournalDirectory, People } from '../seams';
import type { AdminAccountDto, AdminLoginDto } from './dto';
import { isOwnIdentity } from './identity-signature';
import { escapeRegex } from './text';

export interface AccountSearch {
  q?: string;
  role?: 'admin' | 'curator';
  provider?: string;
  suspended?: boolean;
  sort?: 'name' | 'newest' | 'last_login';
  skip?: number;
  limit?: number;
}

const SORTS: Record<NonNullable<AccountSearch['sort']>, Record<string, 1 | -1>> = {
  name: { displayName: 1, _id: 1 },
  newest: { createdAt: -1, _id: -1 },
  last_login: { lastLoginAt: -1, _id: -1 },
};
const SHOWN = {
  displayName: 1,
  orcid: 1,
  email: 1,
  emailConfirmedAt: 1,
  suspended: 1,
  identities: 1,
  createdAt: 1,
  lastLoginAt: 1,
} as const;

interface Roles {
  admins: ReadonlySet<string>;
  curators: ReadonlyMap<string, string[]>;
}

/**
 * For the admin routes. Callers of the reads check `can(actor, 'account.manage')` first. Who is an
 * admin or a curator comes from config and from grants that count, and never from a stored row.
 */
@Injectable()
export class AccountsAdminService {
  constructor(
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @InjectModel(SESSION_MODEL) private readonly sessions: Model<Session>,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    private readonly audit: AuditLog,
    private readonly people: People,
    private readonly journals: JournalDirectory,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async search(
    query: AccountSearch,
  ): Promise<{ items: AdminAccountDto[]; total: number; skip: number; limit: number }> {
    const skip = Math.max(0, Math.trunc(query.skip ?? 0) || 0);
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 50) || 50));
    const roles = await this.roles();
    const filter = this.filter(query, roles);
    const time = this.config.mongo.maxTimeMs;
    const [rows, total] = await Promise.all([
      this.accounts
        .find(filter)
        .select(SHOWN)
        .sort(SORTS[query.sort ?? 'name'])
        .skip(skip)
        .limit(limit)
        .lean<Account[]>()
        .maxTimeMS(time),
      this.accounts.countDocuments(filter).maxTimeMS(time),
    ]);
    return { items: await this.views(rows, roles), total, skip, limit };
  }

  /** One account with its logins. The one place that shows the issuer and subject of another person. */
  async detail(id: string): Promise<{ account: AdminAccountDto; logins: AdminLoginDto[] }> {
    const row = isValidObjectId(id)
      ? await this.accounts
          .findOne({ _id: new Types.ObjectId(id), deletedAt: { $exists: false } })
          .select(SHOWN)
          .lean<Account>()
          .maxTimeMS(this.config.mongo.maxTimeMs)
      : null;
    if (!row) throw new NotFoundException('This account was not found.');
    const [account] = await this.views([row], await this.roles());
    const logins = row.identities.map((i) => ({
      provider: i.provider,
      issuer: i.issuer,
      subject: i.subject,
      linkedAt: i.linkedAt instanceof Date ? i.linkedAt.toISOString() : '',
      valid: this.isOwn(row, i),
    }));
    return { account: account!, logins };
  }

  async setSuspended(
    actor: Actor,
    id: string,
    suspended: boolean,
    reason: string,
  ): Promise<AdminAccountDto> {
    if (!can(actor, 'account.manage'))
      throw new ForbiddenException('Only an administrator can do this.');
    if (!reason.trim()) throw new BadRequestException('Give a reason to keep in the trail.');
    if (id === actor.accountId)
      throw new BadRequestException('You cannot suspend the account you are using.');
    const notFound = new NotFoundException('This account was not found.');
    if (!isValidObjectId(id)) throw notFound;
    const time = this.config.mongo.maxTimeMs;
    const row = await this.accounts
      .findOneAndUpdate(
        { _id: id, deletedAt: { $exists: false } },
        { $set: { suspended } },
        { new: true, maxTimeMS: time },
      )
      .select(SHOWN)
      .lean<Account>();
    if (!row) throw notFound;
    if (suspended) await this.sessions.deleteMany({ accountId: row._id }).maxTimeMS(time);
    await this.audit.append({
      stream: `account:${id}`,
      actor,
      actorRole: 'admin',
      action: suspended ? 'account.suspended' : 'account.reinstated',
      reason,
      isPublic: false,
    });
    return (await this.views([row], await this.roles()))[0]!;
  }

  private async roles(): Promise<Roles> {
    const [admins, curators] = await Promise.all([
      this.people.adminIds(),
      this.journals.curators(),
    ]);
    return { admins: new Set(admins.map(String)), curators };
  }

  private filter(query: AccountSearch, roles: Roles): FilterQuery<Account> {
    const filter: FilterQuery<Account> = { deletedAt: { $exists: false } };
    const text = (typeof query.q === 'string' ? query.q : '').trim().slice(0, 100);
    if (text) {
      const match = { $regex: escapeRegex(text), $options: 'i' };
      filter.$or = [{ displayName: match }, { email: match }, { orcid: match }];
      if (/^[0-9a-f]{24}$/i.test(text)) filter.$or.push({ _id: new Types.ObjectId(text) });
    }
    if (query.role) {
      const ids = query.role === 'admin' ? [...roles.admins] : [...roles.curators.keys()];
      filter._id = { $in: ids.map((id) => new Types.ObjectId(id)) };
    }
    if (query.provider) filter['identities.provider'] = { $eq: query.provider };
    if (query.suspended !== undefined) filter.suspended = query.suspended ? true : { $ne: true };
    return filter;
  }

  private async views(rows: Account[], { admins, curators }: Roles): Promise<AdminAccountDto[]> {
    const journalIds = new Set(rows.flatMap((row) => curators.get(String(row._id)) ?? []));
    const [names, entries] = await Promise.all([
      this.journals.names([...journalIds]),
      this.entryCounts(rows.map((row) => row._id)),
    ]);
    return rows.map((a) => {
      const id = String(a._id);
      return {
        id,
        name: a.displayName,
        ...(a.orcid ? { orcid: a.orcid } : {}),
        ...(a.email ? { email: a.email } : {}),
        emailConfirmed: Boolean(a.email && a.emailConfirmedAt),
        suspended: a.suspended === true,
        providers: a.identities.filter((i) => this.isOwn(a, i)).map((i) => i.provider),
        createdAt: a.createdAt.toISOString(),
        lastLoginAt: a.lastLoginAt?.toISOString() ?? null,
        isAdmin: admins.has(id),
        curatorOf: (curators.get(id) ?? []).map((j) => ({ id: j, name: names.get(j) ?? j })),
        entries: entries.get(id) ?? 0,
      };
    });
  }

  private isOwn(account: Account, identity: Account['identities'][number]): boolean {
    return isOwnIdentity(this.config.signingKey, account._id, identity);
  }

  /** Entries that exist in some form, as the person's own list shows them. */
  private async entryCounts(ids: Types.ObjectId[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await this.entries
      .aggregate<{ _id: Types.ObjectId; n: number }>([
        {
          $match: {
            ownerId: { $in: ids },
            purgedAt: { $exists: false },
            $or: [
              { publishedRevisionId: { $type: 'objectId' } },
              { workingRevisionId: { $type: 'objectId' } },
            ],
          },
        },
        { $group: { _id: '$ownerId', n: { $sum: 1 } } },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    return new Map(rows.map((r) => [String(r._id), r.n]));
  }
}
