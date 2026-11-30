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
import { Account, ACCOUNT_MODEL, Session, SESSION_MODEL } from '../models';
import { Actor, can } from '../permissions/permissions';
import { AuditLog } from '../seams';
import type { AdminAccountDto } from './dto';
import { escapeRegex } from './text';

/** For the admin routes. Callers of `search` check `can(actor, 'account.manage')` first. */
@Injectable()
export class AccountsAdminService {
  constructor(
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @InjectModel(SESSION_MODEL) private readonly sessions: Model<Session>,
    private readonly audit: AuditLog,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async search(
    q: string | undefined,
    skip = 0,
    limit = 50,
  ): Promise<{ items: AdminAccountDto[]; total: number; skip: number; limit: number }> {
    const text = (typeof q === 'string' ? q : '').trim().slice(0, 100);
    const from = Math.max(0, Math.trunc(skip) || 0);
    const size = Math.min(100, Math.max(1, Math.trunc(limit) || 50));
    const filter: FilterQuery<Account> = { deletedAt: { $exists: false } };
    if (text) {
      const match = { $regex: escapeRegex(text), $options: 'i' };
      filter.$or = [{ displayName: match }, { email: match }, { orcid: match }];
      if (/^[0-9a-f]{24}$/i.test(text)) filter.$or.push({ _id: new Types.ObjectId(text) });
    }
    const time = this.config.mongo.maxTimeMs;
    const [rows, total] = await Promise.all([
      this.accounts
        .find(filter)
        .select({
          displayName: 1,
          orcid: 1,
          email: 1,
          emailConfirmedAt: 1,
          suspended: 1,
          'identities.provider': 1,
          createdAt: 1,
          lastLoginAt: 1,
        })
        .sort({ displayName: 1, _id: 1 })
        .skip(from)
        .limit(size)
        .lean<Account[]>()
        .maxTimeMS(time),
      this.accounts.countDocuments(filter).maxTimeMS(time),
    ]);
    return { items: rows.map(view), total, skip: from, limit: size };
  }

  async setSuspended(
    actor: Actor,
    id: string,
    suspended: boolean,
    reason: string,
  ): Promise<AdminAccountDto> {
    if (!can(actor, 'account.manage'))
      throw new ForbiddenException('Only an administrator can do this.');
    if (!reason.trim()) throw new BadRequestException('Give a reason. It is kept in the trail.');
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
    return view(row);
  }
}

const view = (a: Account): AdminAccountDto => ({
  id: String(a._id),
  name: a.displayName,
  ...(a.orcid ? { orcid: a.orcid } : {}),
  ...(a.email ? { email: a.email } : {}),
  emailConfirmed: Boolean(a.email && a.emailConfirmedAt),
  suspended: a.suspended,
  providers: a.identities.map((i) => i.provider),
  createdAt: a.createdAt.toISOString(),
  lastLoginAt: a.lastLoginAt?.toISOString() ?? null,
});
