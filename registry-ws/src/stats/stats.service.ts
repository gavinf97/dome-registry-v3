import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { authorshipAt } from '../entries/authorship';
import type { Authorship } from '../entries/authorship';
import { publicEntries } from '../entries/public-entries';
import { PublicIndex } from '../entries/public-index';
import type { PublicRow } from '../entries/public-entries';
import { ENTRY_MODEL } from '../models';
import type { Entry } from '../models';
import { DOME_FIELD_PATHS } from '../scoring/fields';
import type { DomeContent } from '../scoring/fields';
import { isReported } from '../scoring/score';
import { JournalDirectory } from '../seams';
import { countJournal, countStats, StatsRow } from './count';
import type { JournalStatsDto, StatsDto } from './stats.dto';

const KEEP_MS = 5 * 60_000;
const MAX_ENTRIES = 50_000;
const MAX_JOURNALS = 200;

/**
 * Public figures. They are counted from the entries in memory. Without those, a count reads every
 * published entry, which takes many seconds over a slow link, so only the first caller ever waits
 * for one. Later counts run behind the last answer.
 */
@Injectable()
export class StatsService {
  private readonly log = new Logger(StatsService.name);
  private last?: { at: number; stats: StatsDto };
  private counting?: Promise<StatsDto>;
  private readonly journals = new Map<string, { until: number; stats: JournalStatsDto }>();

  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly index: PublicIndex,
    private readonly directory: JournalDirectory,
  ) {}

  async get(): Promise<StatsDto> {
    if (!this.last) return this.refresh();
    if (Date.now() - this.last.at > KEEP_MS) this.refreshInBackground();
    return this.last.stats;
  }

  /** The figures of one journal. Null when there is no such journal. */
  async journal(id: string): Promise<JournalStatsDto | null> {
    const kept = this.journals.get(id);
    if (kept && kept.until > Date.now()) return kept.stats;
    if (!(await this.directory.get(id))) return null;
    const stats = countJournal(await this.rows(id));
    if (this.journals.size >= MAX_JOURNALS) this.journals.clear();
    this.journals.set(id, { until: Date.now() + KEEP_MS, stats });
    return stats;
  }

  /** Keeps the last answer when a count fails. The next caller tries again. */
  refreshInBackground(): void {
    this.refresh().catch((err: unknown) => {
      this.log.warn(`Count failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    });
  }

  private refresh(): Promise<StatsDto> {
    this.counting ??= this.count()
      .then((stats) => {
        this.last = { at: Date.now(), stats };
        return stats;
      })
      .finally(() => {
        this.counting = undefined;
      });
    return this.counting;
  }

  private async count(): Promise<StatsDto> {
    const rows = await this.rows();
    const ids = [...new Set(rows.flatMap((row) => row.journalId ?? []))];
    return countStats(rows, await this.directory.names(ids));
  }

  /** The public entries, or those of one journal. */
  private async rows(journalId?: string): Promise<StatsRow[]> {
    const held = await this.index.loaded();
    if (!held) return this.read(journalId);
    return held
      .filter((row) => journalId === undefined || row.journalId === journalId)
      .map(({ journalId: id, year, authorship, reported }) => ({
        journalId: id,
        year: typeof year === 'string' ? year : '',
        authorship,
        reported,
      }));
  }

  private async read(journalId?: string): Promise<StatsRow[]> {
    const rows: StatsRow[] = [];
    const cursor = this.entries
      .aggregate<PublicRow & { authorship: Authorship }>([
        ...publicEntries(journalId === undefined ? {} : { journalId }),
        { $limit: MAX_ENTRIES },
        { $addFields: { authorship: authorshipAt('revision') } },
        {
          $project: {
            journalId: 1,
            authorship: 1,
            'revision.publication.year': 1,
            'revision.content': 1,
          },
        },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs })
      .cursor<PublicRow & { authorship: Authorship }>({ batchSize: 200 });
    for await (const { journalId: id, authorship, revision } of cursor) {
      const year = revision.publication?.year;
      rows.push({
        journalId: id ?? null,
        authorship,
        year: typeof year === 'string' ? year : '',
        reported: DOME_FIELD_PATHS.map((path) => {
          const [section, field] = path.split('/') as [keyof DomeContent, string];
          return isReported(
            (revision.content as Partial<DomeContent> | undefined)?.[section]?.[field],
            path,
          );
        }),
      });
    }
    return rows;
  }
}
