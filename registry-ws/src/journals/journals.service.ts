import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ACCOUNT_MODEL, ENTRY_MODEL, JOURNAL_MODEL } from '../models';
import type { Account, Entry, Journal } from '../models';
import { JournalDirectory } from '../seams';
import { GrantReader } from './grant-reader.service';
import { JournalClues, JournalIndex, ListedJournal } from './journal-index';

export interface JournalItem {
  id: string;
  name: string;
  abbreviation?: string;
  issns: string[];
  kind: Journal['kind'];
  active: boolean;
  /** Entries anyone can read. */
  entries: number;
}

const INDEX_MS = 10 * 60_000;
const COUNTS_MS = 60_000;
const MAX_JOURNALS = 200_000;
const LOAD_MAX_TIME_MS = 30_000;

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isText) : []);

/** The journal list, the lookups that use it, and the JournalDirectory seam. */
@Injectable()
export class JournalsService extends JournalDirectory {
  private index?: { value: JournalIndex; until: number };
  private loading?: Promise<JournalIndex>;
  private generation = 0;
  private counts?: { value: ReadonlyMap<string, number>; until: number };

  constructor(
    @InjectModel(JOURNAL_MODEL) private readonly journals: Model<Journal>,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly grants: GrantReader,
  ) {
    super();
  }

  async get(id: string): Promise<{ id: string; name: string; active: boolean } | null> {
    const row = await this.journals
      .findOne({ _id: { $eq: id } })
      .select('name active')
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Journal>();
    return row ? { id: row._id, name: row.name, active: row.active === true } : null;
  }

  async names(ids: string[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids)].slice(0, 5000);
    if (wanted.length === 0) return new Map();
    const rows = await this.journals
      .find({ _id: { $in: wanted } })
      .select('name')
      .limit(wanted.length)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Journal[]>();
    return new Map(rows.map((r) => [r._id, r.name]));
  }

  grantsFor(accountId: Types.ObjectId): Promise<string[]> {
    return this.grants.journalsFor(accountId);
  }

  curatorsOf(journalId: string): Promise<Types.ObjectId[]> {
    return this.grants.curatorsOf(journalId);
  }

  async alertMailbox(journalId: string): Promise<string | null> {
    const row = await this.journals
      .findOne({ _id: { $eq: journalId }, active: true })
      .select('alertMailbox')
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Journal>();
    return isText(row?.alertMailbox) ? row.alertMailbox : null;
  }

  /** The journal id for an NLM id, ISSNs or names. Null when the answer would be a guess. */
  async match(clues: JournalClues): Promise<string | null> {
    return (await this.loaded()).match(clues);
  }

  async search(q: string, limit: number): Promise<JournalItem[]> {
    const [index, counts] = await Promise.all([this.loaded(), this.entryCounts()]);
    const found = q.trim()
      ? index.search(q, limit, counts)
      : index
          .all()
          .filter((j) => j.active || counts.has(j._id))
          .sort(
            (a, b) =>
              Number(b.active) - Number(a.active) ||
              (counts.get(b._id) ?? 0) - (counts.get(a._id) ?? 0) ||
              (a.name < b.name ? -1 : 1),
          )
          .slice(0, limit);
    return found.map((j) => this.item(j, counts));
  }

  async find(id: string): Promise<JournalItem | null> {
    const row = await this.journals
      .findOne({ _id: { $eq: id } })
      .select('name abbreviation issns kind active')
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Journal>();
    return row ? this.item({ ...row, aliases: [], keys: [] }, await this.entryCounts()) : null;
  }

  /** Curators who chose to show their name. */
  async namedCurators(journalId: string): Promise<Types.ObjectId[]> {
    const ids = await this.grants.curatorsOf(journalId);
    if (ids.length === 0) return [];
    const rows = await this.accounts
      .find({ _id: { $in: ids }, showName: true, suspended: false, deletedAt: null })
      .select('_id')
      .limit(ids.length)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<{ _id: Types.ObjectId }[]>();
    return rows.map((r) => r._id);
  }

  /** Called after an admin changes a journal. */
  invalidate(): void {
    this.index = undefined;
    this.loading = undefined;
    this.generation++;
  }

  async loaded(): Promise<JournalIndex> {
    if (this.index && this.index.until > Date.now()) return this.index.value;
    const stale = this.index?.value;
    this.loading ??= this.load();
    try {
      return await this.loading;
    } catch (err) {
      // The old list is better than none while the database is away.
      if (stale) return stale;
      throw err;
    }
  }

  private async load(): Promise<JournalIndex> {
    const generation = this.generation;
    try {
      // Read in batches, so the raw rows never sit in memory beside the index.
      const cursor = this.journals
        .find({})
        .select('name abbreviation issns aliases keys kind active')
        .limit(MAX_JOURNALS)
        .maxTimeMS(LOAD_MAX_TIME_MS)
        .lean<Journal[]>()
        .cursor({ batchSize: 2000 });
      const listed: ListedJournal[] = [];
      for await (const r of cursor as AsyncIterable<Journal>)
        if (isText(r._id) && isText(r.name))
          listed.push({
            _id: r._id,
            name: r.name,
            ...(isText(r.abbreviation) ? { abbreviation: r.abbreviation } : {}),
            issns: texts(r.issns),
            aliases: texts(r.aliases),
            keys: texts(r.keys),
            kind: r.kind,
            active: r.active === true,
          });
      const index = new JournalIndex(listed);
      if (generation === this.generation)
        this.index = { value: index, until: Date.now() + (index.size > 0 ? INDEX_MS : 5_000) };
      return index;
    } finally {
      if (generation === this.generation) this.loading = undefined;
    }
  }

  private async entryCounts(): Promise<ReadonlyMap<string, number>> {
    if (this.counts && this.counts.until > Date.now()) return this.counts.value;
    const rows = await this.entries
      .aggregate<{ _id: string; n: number }>([
        {
          $match: {
            journalId: { $type: 'string' },
            publishedRevisionId: { $ne: null },
            withdrawn: null,
            purgedAt: null,
          },
        },
        { $group: { _id: '$journalId', n: { $sum: 1 } } },
        { $limit: 20_000 },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    const value = new Map(rows.map((r) => [r._id, r.n]));
    this.counts = { value, until: Date.now() + COUNTS_MS };
    return value;
  }

  private item(j: ListedJournal, counts: ReadonlyMap<string, number>): JournalItem {
    return {
      id: j._id,
      name: j.name,
      ...(j.abbreviation ? { abbreviation: j.abbreviation } : {}),
      issns: texts(j.issns),
      kind: j.kind,
      active: j.active === true,
      entries: counts.get(j._id) ?? 0,
    };
  }
}
