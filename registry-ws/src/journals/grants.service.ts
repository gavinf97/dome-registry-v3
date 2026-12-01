import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ACCOUNT_MODEL, JOURNAL_GRANT_MODEL, JOURNAL_MODEL } from '../models';
import type { Account, Journal, JournalGrant } from '../models';
import { Actor, can } from '../permissions/permissions';
import { Alerts, AuditLog, People } from '../seams';
import {
  GRANT_REVOKED,
  GrantReader,
  journalStream,
  REVOCATION_STREAM,
} from './grant-reader.service';
import { GrantFacts, GrantState, signGrant } from './grant-signing';

export interface GrantView {
  id: string;
  journalId: string;
  account: { id: string; name: string; orcid?: string };
  grantedBy: { id: string; name: string; orcid?: string };
  grantedAt: Date;
  endsAt?: Date;
  revokedAt?: Date;
  state: GrantState;
  /** True when the grant gives rights while its journal is open for review. */
  valid: boolean;
}

const MAX_REASON = 2000;

/** Lets an admin give one account the right to review for one journal, and take it away. */
@Injectable()
export class GrantsService {
  constructor(
    @InjectModel(JOURNAL_GRANT_MODEL) private readonly grants: Model<JournalGrant>,
    @InjectModel(JOURNAL_MODEL) private readonly journals: Model<Journal>,
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly reader: GrantReader,
    private readonly audit: AuditLog,
    private readonly people: People,
    private readonly alerts: Alerts,
  ) {}

  async list(actor: Actor, journalId: string): Promise<GrantView[]> {
    this.check(actor);
    await this.journal(journalId);
    const rows = await this.reader.describe(journalId);
    return this.views(rows);
  }

  /** Every grant of one account, with the name of its journal. */
  async listFor(
    actor: Actor,
    accountId: string,
  ): Promise<(GrantView & { journal: { id: string; name: string } })[]> {
    this.check(actor);
    const rows = await this.reader.describeAccount(new Types.ObjectId(accountId));
    const ids = [...new Set(rows.map(({ grant }) => String(grant.journalId)))];
    const journals = await this.journals
      .find({ _id: { $in: ids } })
      .select('name')
      .limit(Math.max(ids.length, 1))
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Journal[]>();
    const names = new Map(journals.map((j) => [j._id, j.name]));
    return (await this.views(rows)).map((view) => ({
      ...view,
      journal: { id: view.journalId, name: names.get(view.journalId) ?? view.journalId },
    }));
  }

  async grant(
    actor: Actor,
    journalId: string,
    input: { accountId: string; endsAt?: Date },
  ): Promise<GrantView> {
    this.check(actor);
    const journal = await this.journal(journalId);
    if (!isValidObjectId(input.accountId)) throw new NotFoundException('There is no such account.');
    const endsAt = input.endsAt;
    if (endsAt && !(endsAt.getTime() > Date.now()))
      throw new BadRequestException('The end date must be in the future.');
    const accountId = new Types.ObjectId(input.accountId);
    const account = await this.accounts
      .findOne({ _id: accountId, suspended: false, deletedAt: null })
      .select('_id')
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean();
    if (!account) throw new NotFoundException('There is no such account, or it is suspended.');
    const held = await this.reader.describe(journalId);
    if (held.some((h) => h.state === 'live' && h.grant.accountId.equals(accountId)))
      throw new ConflictException('This person can already review for this journal.');

    const facts: GrantFacts = {
      _id: new Types.ObjectId(),
      accountId,
      journalId: journal._id,
      grantedBy: new Types.ObjectId(actor.accountId),
      grantedAt: new Date(),
      ...(endsAt ? { endsAt } : {}),
    };
    const row: JournalGrant = { ...facts, signature: signGrant(this.config.signingKey, facts) };
    await this.grants.create(row);
    await this.audit.append({
      stream: journalStream(journal._id),
      actor,
      actorRole: 'admin',
      action: 'grant.given',
      detail: {
        grantId: String(row._id),
        accountId: String(accountId),
        ...(endsAt ? { endsAt: endsAt.toISOString() } : {}),
      },
      isPublic: false,
    });
    this.reader.forget(journal._id);
    await this.alerts.toAccount(
      accountId,
      'grant-given',
      { journal: journal.name },
      `grant-given:${String(row._id)}`,
    );
    return (await this.views([{ grant: row, state: 'live' }]))[0]!;
  }

  /**
   * The trail is written first. If the service stops before the row changes, the grant already
   * counts as revoked, because every read checks the trail.
   */
  async revoke(actor: Actor, grantId: string, reason: string): Promise<GrantView> {
    this.check(actor);
    const text = reason.trim().slice(0, MAX_REASON);
    if (!text) throw new BadRequestException('Please give a reason.');
    const row = isValidObjectId(grantId)
      ? await this.grants
          .findById(new Types.ObjectId(grantId))
          .maxTimeMS(this.config.mongo.maxTimeMs)
          .lean<JournalGrant>()
      : null;
    if (!row) throw new NotFoundException('There is no such grant.');
    const before = this.reader.stateOf(row);
    if (before === 'revoked') throw new ConflictException('This grant was already removed.');

    const journalId = String(row.journalId);
    for (const stream of [REVOCATION_STREAM, journalStream(journalId)])
      await this.audit.append({
        stream,
        actor,
        actorRole: 'admin',
        action: GRANT_REVOKED,
        reason: text,
        detail: { grantId: String(row._id), accountId: String(row.accountId) },
        isPublic: false,
      });
    const revoked = { revokedAt: new Date(), revokedBy: new Types.ObjectId(actor.accountId) };
    const facts: GrantFacts = { ...row, journalId, ...revoked };
    // A row with a bad signature is closed without a new one, so its contents are never endorsed.
    const signature = before === 'invalid' ? 'revoked' : signGrant(this.config.signingKey, facts);
    await this.grants
      .updateOne({ _id: row._id }, { $set: { ...revoked, signature } })
      .maxTimeMS(this.config.mongo.maxTimeMs);
    this.reader.forget(journalId);

    if (before === 'live') {
      const journal = await this.journals
        .findById(journalId)
        .select('name')
        .maxTimeMS(this.config.mongo.maxTimeMs)
        .lean<Journal>();
      await this.alerts.toAccount(
        row.accountId,
        'grant-ended',
        { journal: journal?.name ?? '' },
        `grant-ended:${String(row._id)}`,
      );
    }
    const state: GrantState = before === 'invalid' ? 'invalid' : 'revoked';
    return (await this.views([{ grant: { ...facts, signature }, state }]))[0]!;
  }

  private check(actor: Actor): void {
    if (!can(actor, 'grant.manage')) throw new ForbiddenException('Only an admin can do this.');
  }

  private async journal(id: string): Promise<Journal> {
    const journal = await this.journals
      .findOne({ _id: { $eq: id } })
      .select('name active')
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Journal>();
    if (!journal) throw new NotFoundException('There is no such journal.');
    return journal;
  }

  private async views(rows: { grant: JournalGrant; state: GrantState }[]): Promise<GrantView[]> {
    const id = (value: unknown) => (value instanceof Types.ObjectId ? value : null);
    const names = await this.people.publicNames(
      rows.flatMap(({ grant }) => [id(grant.accountId), id(grant.grantedBy)]),
    );
    const person = (value: unknown) =>
      names.get(String(value)) ?? { id: id(value) ? String(value) : '', name: 'Unknown' };
    return rows.map(({ grant, state }) => ({
      id: String(grant._id),
      journalId: String(grant.journalId),
      account: person(grant.accountId),
      grantedBy: person(grant.grantedBy),
      grantedAt: grant.grantedAt,
      ...(grant.endsAt ? { endsAt: grant.endsAt } : {}),
      ...(grant.revokedAt ? { revokedAt: grant.revokedAt } : {}),
      state,
      valid: state === 'live',
    }));
  }
}
