import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import type { Model } from 'mongoose';
import { randomToken, sha256 } from '../common/signing';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import * as m from '../models';
import type { Account } from '../models';
import type { Actor } from '../permissions/permissions';
import { Alerts, AuditLog, JournalDirectory } from '../seams';
import type { AccountDto, UpdateAccountDto } from './dto';
import { isOwnIdentity } from './identity-signature';
import { ConfirmationLimit } from './mail-limit';
import { escapeRegex, FORMER } from './text';

const CONFIRM_HOURS = 24;
const EXPORT_LIMIT = 5000;

@Injectable()
export class AccountsService {
  private readonly logger = new Logger(AccountsService.name);
  private readonly limit = new ConfirmationLimit();

  constructor(
    @InjectModel(m.ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @InjectModel(m.SESSION_MODEL) private readonly sessions: Model<m.Session>,
    @InjectModel(m.API_TOKEN_MODEL) private readonly tokens: Model<m.ApiToken>,
    @InjectModel(m.ENTRY_MODEL) private readonly entries: Model<m.Entry>,
    @InjectModel(m.REVISION_MODEL) private readonly revisions: Model<m.Revision>,
    @InjectModel(m.NOTE_MODEL) private readonly notes: Model<m.Note>,
    @InjectModel(m.JOURNAL_GRANT_MODEL) private readonly grants: Model<m.JournalGrant>,
    @InjectModel(m.JOURNAL_REQUEST_MODEL) private readonly requests: Model<m.JournalRequest>,
    @InjectModel(m.CLAIM_REQUEST_MODEL) private readonly claimRequests: Model<m.ClaimRequest>,
    @InjectModel(m.COPILOT_RUN_MODEL) private readonly runs: Model<m.CopilotRun>,
    @InjectModel(m.AUDIT_MODEL) private readonly events: Model<m.AuditEvent>,
    @InjectModel(m.MAIL_MODEL) private readonly mail: Model<m.MailJob>,
    private readonly audit: AuditLog,
    private readonly alerts: Alerts,
    private readonly journals: JournalDirectory,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async me(actor: Actor): Promise<AccountDto> {
    const account = await this.load(actor);
    let names = new Map<string, string>();
    try {
      if (actor.curatorOf.length) names = await this.journals.names([...actor.curatorOf]);
    } catch {
      this.logger.error('Journal names could not be read');
    }
    return {
      id: String(account._id),
      name: account.displayName,
      showName: account.showName,
      ...(account.orcid ? { orcid: account.orcid } : {}),
      ...(account.email ? { email: account.email } : {}),
      emailConfirmed: Boolean(account.email && account.emailConfirmedAt),
      alerts: account.alerts,
      // A login that was added by editing the database is never shown as the person's own.
      identities: account.identities
        .filter((i) => isOwnIdentity(this.config.signingKey, account._id, i))
        .map(({ provider, linkedAt, issuer, subject }) => ({
          provider,
          linkedAt: linkedAt.toISOString(),
          issuer,
          subject,
        })),
      isAdmin: actor.isAdmin,
      curatorOf: actor.curatorOf.map((id) => ({ id, name: names.get(id) ?? id })),
    };
  }

  async update(actor: Actor, dto: UpdateAccountDto): Promise<AccountDto> {
    const account = await this.load(actor);
    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    if (dto.name !== undefined && dto.name !== account.displayName) set.displayName = dto.name;
    if (dto.showName !== undefined && dto.showName !== account.showName)
      set.showName = dto.showName;
    if (dto.alerts !== undefined && dto.alerts !== account.alerts) set.alerts = dto.alerts;

    let confirm: { email: string; token: string } | undefined;
    const confirmed = account.email === dto.email && account.emailConfirmedAt;
    if (dto.email === '') {
      for (const field of EMAIL_FIELDS) unset[field] = 1;
    } else if (dto.email !== undefined && !confirmed) {
      if (!this.limit.allow(actor.accountId, dto.email))
        throw new HttpException(
          'A confirmation email was just sent, so check your inbox or try again later.',
          429,
        );
      confirm = { email: dto.email, token: randomToken(32) };
      set.email = dto.email;
      set.emailTokenHash = sha256(confirm.token);
      set.emailTokenExpires = new Date(Date.now() + CONFIRM_HOURS * 3_600_000);
      unset.emailConfirmedAt = 1;
    }

    const changed = [...Object.keys(set), ...Object.keys(unset)];
    if (changed.length) {
      await this.accounts
        .updateOne(
          { _id: account._id, deletedAt: { $exists: false } },
          {
            ...(Object.keys(set).length ? { $set: set } : {}),
            ...(Object.keys(unset).length ? { $unset: unset } : {}),
          },
        )
        .maxTimeMS(this.config.mongo.maxTimeMs);
      // Names the fields and never their values, because the trail cannot be edited later.
      const visible = { displayName: 'name', showName: 'showName', alerts: 'alerts' } as const;
      const fields: string[] = Object.entries(visible)
        .filter(([field]) => changed.includes(field))
        .map(([, label]) => label);
      if (changed.some((f) => f.startsWith('email'))) fields.push('email');
      await this.record(actor, 'account.changed', fields);
    }
    if (confirm)
      // After the mark "#", so the token stays out of server logs.
      await this.alerts.confirmation(
        confirm.email,
        `${this.config.publicOrigin}/account/confirm-email#token=${confirm.token}`,
        `confirm:${actor.accountId}:${sha256(confirm.token).slice(0, 16)}`,
      );
    return this.me(actor);
  }

  /** Works once, for the person who asked, until it expires. */
  async confirmEmail(actor: Actor, token: string): Promise<void> {
    const now = new Date();
    const result = await this.accounts
      .updateOne(
        {
          _id: actor.accountId,
          deletedAt: { $exists: false },
          email: { $exists: true },
          emailTokenHash: sha256(token),
          emailTokenExpires: { $gt: now },
        },
        { $set: { emailConfirmedAt: now }, $unset: { emailTokenHash: 1, emailTokenExpires: 1 } },
      )
      .maxTimeMS(this.config.mongo.maxTimeMs);
    if (result.modifiedCount !== 1)
      throw new BadRequestException(
        'This link was used or has expired, so save your email address again to get a new one.',
      );
    await this.record(actor, 'account.email_confirmed');
  }

  /** Everything held about the person, without secrets or hashes. */
  async export(actor: Actor): Promise<Record<string, unknown>> {
    const account = await this.load(actor);
    const id = account._id;
    const list = <T>(
      model: Model<any>,
      filter: Record<string, unknown>,
      projection: Record<string, 0 | 1>,
    ): Promise<T[]> =>
      model
        .find(filter)
        .select(projection)
        .limit(EXPORT_LIMIT)
        .lean<T[]>()
        .maxTimeMS(this.config.mongo.maxTimeMs)
        .exec();
    return {
      exportedAt: new Date().toISOString(),
      account: {
        id: String(id),
        name: account.displayName,
        showName: account.showName,
        orcid: account.orcid,
        email: account.email,
        emailConfirmedAt: account.emailConfirmedAt,
        alerts: account.alerts,
        logins: account.identities.map(({ issuer, subject, provider, linkedAt }) => ({
          issuer,
          subject,
          provider,
          linkedAt,
        })),
        createdAt: account.createdAt,
        lastLoginAt: account.lastLoginAt,
      },
      sessions: await list(
        this.sessions,
        { accountId: id },
        { _id: 0, createdAt: 1, expiresAt: 1 },
      ),
      tokens: await list(
        this.tokens,
        { accountId: id },
        { _id: 0, name: 1, scope: 1, createdAt: 1, expiresAt: 1, lastUsedAt: 1 },
      ),
      entries: await list(
        this.entries,
        { ownerId: id },
        { _id: 0, shortid: 1, journalId: 1, createdAt: 1, updatedAt: 1 },
      ),
      revisions: await list(
        this.revisions,
        { createdBy: id },
        {
          state: 1,
          versionNumber: 1,
          publication: 1,
          content: 1,
          changeNote: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      ),
      notes: await list(
        this.notes,
        { authorId: id },
        { _id: 0, entryId: 1, audience: 1, text: 1, createdAt: 1 },
      ),
      journalGrants: await list(
        this.grants,
        { accountId: id },
        { _id: 0, journalId: 1, grantedAt: 1, endsAt: 1, revokedAt: 1 },
      ),
      journalRequests: await list(
        this.requests,
        { requestedBy: id },
        { _id: 0, name: 1, issn: 1, url: 1, state: 1, createdAt: 1 },
      ),
      claimRequests: await list(
        this.claimRequests,
        { requestedBy: id },
        { _id: 0, entryId: 1, message: 1, state: 1, createdAt: 1, decidedAt: 1, reason: 1 },
      ),
      copilotRuns: await list(
        this.runs,
        { accountId: id },
        { _id: 0, provider: 1, model: 1, host: 1, state: 1, startedAt: 1, finishedAt: 1 },
      ),
      actions: await list(
        this.events,
        { actorId: id },
        { _id: 0, stream: 1, at: 1, actorRole: 1, action: 1, reason: 1 },
      ),
    };
  }

  /** Removes the personal fields. Entries and the trail keep the account id, which names nobody. */
  async remove(actor: Actor): Promise<void> {
    const account = await this.load(actor);
    const id = account._id;
    const time = this.config.mongo.maxTimeMs;
    await this.mail
      .deleteMany({
        $or: [
          { key: { $regex: `^${escapeRegex(`confirm:${actor.accountId}:`)}` } },
          // Only a confirmed address is known to be this person's own.
          ...(account.email && account.emailConfirmedAt ? [{ to: account.email }] : []),
        ],
      })
      .maxTimeMS(time);
    await this.tokens.deleteMany({ accountId: id }).maxTimeMS(time);
    await this.accounts
      .updateOne(
        { _id: id, deletedAt: { $exists: false } },
        {
          $set: {
            identities: [],
            displayName: FORMER,
            showName: false,
            alerts: 'off',
            deletedAt: new Date(),
          },
          $unset: {
            orcid: 1,
            lastLoginAt: 1,
            ...Object.fromEntries(EMAIL_FIELDS.map((f) => [f, 1])),
          },
        },
      )
      .maxTimeMS(time);
    await this.sessions.deleteMany({ accountId: id }).maxTimeMS(time);
    // An open request to take over an entry could only give it to an account that is gone.
    await this.claimRequests.deleteMany({ requestedBy: id, state: 'open' }).maxTimeMS(time);
    await this.record(actor, 'account.deleted');
  }

  private async load(actor: Actor): Promise<Account> {
    const account = await this.accounts
      .findOne({ _id: new Types.ObjectId(actor.accountId), deletedAt: { $exists: false } })
      .select({ emailTokenHash: 0, emailTokenExpires: 0 })
      .lean<Account>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    if (!account) throw new UnauthorizedException('Please sign in.');
    return account;
  }

  private record(actor: Actor, action: string, changedFields?: string[]): Promise<void> {
    return this.audit.append({
      stream: `account:${actor.accountId}`,
      actor,
      actorRole: 'owner',
      action,
      changedFields,
      isPublic: false,
    });
  }
}

const EMAIL_FIELDS = ['email', 'emailConfirmedAt', 'emailTokenHash', 'emailTokenExpires'] as const;
