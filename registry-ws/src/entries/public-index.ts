import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL } from '../models';
import type { Entry } from '../models';
import { authorshipAt } from './authorship';
import { publicEntries } from './public-entries';
import { LoadedRow, PublicEntryRow, stampOf, Stamped, toPublicRow } from './public-rows';

/** Above this the lists read the database again, so that memory stays small. */
export const MAX_ROWS = 20_000;
/** A list starts a check behind its answer when the last check is older than this. */
export const CHECK_MS = 60_000;
/** A list waits for the check when the last one is older than this. */
export const WAIT_MS = 5 * 60_000;
const RELOAD_MS = 60 * 60_000;
const RETRY_MS = 10_000;
const LOAD_MAX_TIME_MS = 60_000;

type Rows = Map<string, PublicEntryRow>;

const PROJECTION: PipelineStage.Project['$project'] = {
  shortid: 1,
  journalId: 1,
  isAiGenerated: 1,
  publishedVersions: 1,
  publishedRevisionId: 1,
  flag: 1,
  rev: 1,
  updatedAt: 1,
  authorship: 1,
  'revision._id': 1,
  'revision.publication': 1,
  'revision.content': 1,
  'revision.score': 1,
  'revision.publishedAt': 1,
  'revision.updatedAt': 1,
  'revision.versionNumber': 1,
};

/**
 * Every public entry, held in memory, so that a search does not read the whole database each time.
 *
 * A change made by this service is read again before the change returns. Changes made elsewhere are
 * found by a check of the stamps. When a row cannot be read again, the whole index is dropped, and
 * the lists use the database until it is loaded. An old row is never preferred to a slow answer.
 */
@Injectable()
export class PublicIndex {
  private readonly log = new Logger(PublicIndex.name);
  private rows?: Rows;
  private list?: readonly PublicEntryRow[];
  private loading?: Promise<void>;
  private checking?: Promise<void>;
  private checkedAt = 0;
  private loadedAt = 0;
  private retryAt = 0;
  private isTooLarge = false;
  private isOn = false;
  /** Entries that changed while a load was running. */
  private readonly missed = new Set<string>();
  /** One change at a time, so an older read never replaces a newer one. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Turns the index on and loads it. Nothing has to wait for it. */
  start(): Promise<void> {
    this.isOn = true;
    return this.load();
  }

  /** Waits for a load that is running. Null when the lists must read the database. */
  async loaded(): Promise<readonly PublicEntryRow[] | null> {
    await this.loading;
    return this.current();
  }

  /** The public entries. Null when the lists must read the database. */
  async current(): Promise<readonly PublicEntryRow[] | null> {
    if (!this.isOn) return null;
    const now = Date.now();
    if (!this.rows) {
      if (!this.loading && !this.isTooLarge && now >= this.retryAt) void this.load();
      return null;
    }
    if (now - this.loadedAt > RELOAD_MS && !this.loading) void this.load();
    if (now - this.checkedAt > CHECK_MS) {
      const check = this.check();
      if (now - this.checkedAt > WAIT_MS) await check;
    }
    if (!this.rows) return null;
    this.list ??= [...this.rows.values()];
    return this.list;
  }

  /** Called after every change to an entry. Resolves when the lists show the change. */
  async changed(id: Types.ObjectId): Promise<void> {
    const key = String(id);
    if (this.loading) this.missed.add(key);
    if (this.rows) await this.again([key]);
  }

  /** Finds changes that were made outside this service. */
  check(): Promise<void> {
    this.checking ??= this.compare()
      .catch((err: unknown) => this.drop('The check of the public entries failed', err))
      .finally(() => {
        this.checking = undefined;
      });
    return this.checking;
  }

  private load(): Promise<void> {
    if (this.loading) return this.loading;
    this.missed.clear();
    const started = Date.now();
    const loading = this.readAll()
      .then((rows) => this.inTurn(() => this.swap(rows, started)))
      .catch((err: unknown) => this.drop('The public entries could not be loaded', err))
      .finally(() => {
        this.loading = undefined;
      });
    this.loading = loading;
    return loading;
  }

  private async readAll(): Promise<Rows | null> {
    const rows: Rows = new Map();
    for await (const row of this.read({}, LOAD_MAX_TIME_MS)) {
      rows.set(row.id, row);
      if (rows.size > MAX_ROWS) return null;
    }
    return rows;
  }

  /** Entries that changed during the load are read again first, so a change is never lost. */
  private async swap(rows: Rows | null, started: number): Promise<void> {
    if (!rows) {
      this.isTooLarge = true;
      this.rows = this.list = undefined;
      this.log.warn(`More than ${MAX_ROWS} public entries. The lists read the database.`);
      return;
    }
    while (this.missed.size) {
      const ids = [...this.missed];
      this.missed.clear();
      await this.readInto(rows, ids);
    }
    this.rows = rows;
    this.list = undefined;
    this.loadedAt = this.checkedAt = started;
    this.log.log(`Loaded ${rows.size} public entries in ${Date.now() - started} ms`);
  }

  private again(ids: string[]): Promise<void> {
    return this.inTurn(async () => {
      if (!this.rows) return;
      try {
        await this.readInto(this.rows, ids);
        this.list = undefined;
      } catch (err) {
        this.drop('A changed entry could not be read again', err);
      }
    });
  }

  private async readInto(rows: Rows, ids: string[]): Promise<void> {
    const found = new Map<string, PublicEntryRow>();
    const match = { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } };
    for await (const row of this.read(match, this.config.mongo.maxTimeMs)) found.set(row.id, row);
    for (const id of ids) {
      const row = found.get(id);
      if (row) rows.set(id, row);
      else rows.delete(id);
    }
  }

  private async compare(): Promise<void> {
    if (!this.rows) return;
    const started = Date.now();
    const stamps = await this.entries
      .aggregate<Stamped & { _id: Types.ObjectId }>([
        ...publicEntries(),
        { $limit: MAX_ROWS + 1 },
        {
          $project: {
            rev: 1,
            updatedAt: 1,
            publishedRevisionId: 1,
            journalId: 1,
            isAiGenerated: 1,
            flag: 1,
            'revision.updatedAt': 1,
          },
        },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    const rows = this.rows;
    if (!rows) return;
    const now = new Map(stamps.map((s) => [String(s._id), stampOf(s)]));
    // Anything that differs is read again, also when it seems gone, because it may be newer here.
    const differ = [...new Set([...now.keys(), ...rows.keys()])].filter(
      (id) => rows.get(id)?.stamp !== now.get(id),
    );
    if (differ.length) await this.again(differ);
    this.checkedAt = started;
  }

  private async *read(
    match: PipelineStage.Match['$match'],
    maxTimeMS: number,
  ): AsyncGenerator<PublicEntryRow> {
    const cursor = this.entries
      .aggregate<LoadedRow>([
        ...publicEntries(match),
        { $limit: MAX_ROWS + 1 },
        { $addFields: { authorship: authorshipAt('revision') } },
        { $project: PROJECTION },
      ])
      .option({ maxTimeMS })
      .cursor<LoadedRow>({ batchSize: 200 });
    for await (const row of cursor) yield toPublicRow(row);
  }

  private drop(message: string, err: unknown): void {
    this.rows = this.list = undefined;
    this.retryAt = Date.now() + RETRY_MS;
    this.log.warn(`${message}: ${err instanceof Error ? err.message : 'unknown error'}`);
  }

  private inTurn<T>(task: () => Promise<T>): Promise<T> {
    const turn = this.queue.then(task);
    this.queue = turn.catch(() => undefined);
    return turn;
  }
}
