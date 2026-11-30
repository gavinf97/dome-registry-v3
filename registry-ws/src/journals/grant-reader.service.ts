import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { JOURNAL_GRANT_MODEL, JOURNAL_MODEL } from '../models';
import type { Journal, JournalGrant } from '../models';
import { AuditLog } from '../seams';
import { GrantState, grantState } from './grant-signing';

export const GRANT_REVOKED = 'grant.revoked';
/** Every revocation is written here as well as to the stream of its journal. */
export const REVOCATION_STREAM = 'journal-grants';
export const journalStream = (journalId: string): string => `journal:${journalId}`;

const MAX_GRANTS = 500;
const TRAIL_CACHE_MS = 30_000;
const MAX_CACHED = 2_000;

/**
 * Reads grants and decides which ones count. It depends on the database, the config and the audit
 * log only, so any feature can inject it without a cycle.
 *
 * A signature alone cannot show that a row was copied while the grant was live and put back after it
 * was revoked. Each revocation is also written to two signed audit chains, one for the journal and
 * one for all journals, and every grant is checked against both.
 */
@Injectable()
export class GrantReader {
  private readonly logger = new Logger(GrantReader.name);
  private readonly reported = new Set<string>();
  /** Grant ids each stream shows as revoked. Null when the stream does not verify. */
  private readonly trails = new Map<
    string,
    { until: number; revoked: ReadonlySet<string> | null }
  >();

  constructor(
    @InjectModel(JOURNAL_GRANT_MODEL) private readonly grants: Model<JournalGrant>,
    @InjectModel(JOURNAL_MODEL) private readonly journals: Model<Journal>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditLog,
  ) {}

  /** Journals open for review where this account holds a grant that counts. */
  async journalsFor(accountId: Types.ObjectId): Promise<string[]> {
    const live = this.live(await this.find({ accountId }));
    if (live.length === 0) return [];
    const ids = [...new Set(live.map((g) => g.journalId))];
    const open = await this.openJournals(ids);
    const counted: string[] = [];
    for (const id of ids) {
      if (!open.has(id)) continue;
      const revoked = await this.revokedInTrail(id);
      if (revoked && live.some((g) => g.journalId === id && !revoked.has(String(g._id))))
        counted.push(id);
    }
    return counted.sort();
  }

  async curatorsOf(journalId: string): Promise<Types.ObjectId[]> {
    const live = this.live(await this.find({ journalId }));
    if (live.length === 0 || !(await this.openJournals([journalId])).has(journalId)) return [];
    const revoked = await this.revokedInTrail(journalId);
    if (!revoked) return [];
    const ids = new Map<string, Types.ObjectId>();
    for (const g of live)
      if (!revoked.has(String(g._id))) ids.set(String(g.accountId), g.accountId);
    return [...ids.values()];
  }

  /** Every stored grant of a journal with the state it has in practice, for admins. */
  async describe(journalId: string): Promise<{ grant: JournalGrant; state: GrantState }[]> {
    const rows = await this.find({ journalId });
    const revoked = await this.revokedInTrail(journalId);
    return rows.map((grant) => {
      const state = this.stateOf(grant);
      if (state !== 'live') return { grant, state };
      // A live row the trail shows as revoked was put back, so it is not a valid grant.
      return { grant, state: revoked && !revoked.has(String(grant._id)) ? 'live' : 'invalid' };
    });
  }

  stateOf(grant: JournalGrant): GrantState {
    const state = grantState(this.config.signingKey, grant);
    if (state === 'invalid')
      this.report(
        `signature ${String(grant._id)}`,
        'A journal grant with a bad signature was ignored.',
      );
    return state;
  }

  /** Called after a change, so it takes effect on the next request. */
  forget(journalId: string): void {
    this.trails.delete(journalStream(journalId));
    this.trails.delete(REVOCATION_STREAM);
  }

  private live(rows: JournalGrant[]): JournalGrant[] {
    return rows.filter((row) => this.stateOf(row) === 'live');
  }

  private async find(filter: {
    accountId?: Types.ObjectId;
    journalId?: string;
  }): Promise<JournalGrant[]> {
    const query =
      filter.accountId === undefined
        ? { journalId: { $eq: filter.journalId } }
        : { accountId: { $eq: new Types.ObjectId(String(filter.accountId)) } };
    return this.grants
      .find(query)
      .select('accountId journalId grantedBy grantedAt endsAt revokedAt revokedBy signature')
      .sort({ grantedAt: -1 })
      .limit(MAX_GRANTS)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<JournalGrant[]>();
  }

  private async openJournals(ids: string[]): Promise<Set<string>> {
    const rows = await this.journals
      .find({ _id: { $in: ids }, active: true })
      .select('_id')
      .limit(ids.length)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<{ _id: string }[]>();
    return new Set(rows.map((r) => r._id));
  }

  /** Null when a trail does not verify. Nobody gets rights from a grant until an admin looks. */
  private async revokedInTrail(journalId: string): Promise<ReadonlySet<string> | null> {
    const own = await this.revokedInStream(journalStream(journalId));
    const all = await this.revokedInStream(REVOCATION_STREAM);
    return own && all ? new Set([...own, ...all]) : null;
  }

  private async revokedInStream(stream: string): Promise<ReadonlySet<string> | null> {
    const cached = this.trails.get(stream);
    if (cached && cached.until > Date.now()) return cached.revoked;
    const { events, intact } = await this.audit.read(stream, { publicOnly: false });
    const revoked = new Set<string>();
    for (const { action, detail } of events)
      if (action === GRANT_REVOKED && typeof detail?.grantId === 'string')
        revoked.add(detail.grantId);
    if (!intact)
      this.report(
        `trail ${stream}`,
        'An audit trail that holds grant changes does not verify. Its grants are ignored.',
      );
    if (this.trails.size >= MAX_CACHED) this.trails.clear();
    this.trails.set(stream, {
      until: Date.now() + TRAIL_CACHE_MS,
      revoked: intact ? revoked : null,
    });
    return intact ? revoked : null;
  }

  /** Says each problem once, and never prints what the row holds. */
  private report(key: string, message: string): void {
    if (this.reported.has(key)) return;
    if (this.reported.size >= MAX_CACHED) this.reported.clear();
    this.reported.add(key);
    this.logger.warn(message);
  }
}
