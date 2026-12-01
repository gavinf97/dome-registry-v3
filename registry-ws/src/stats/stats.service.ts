import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { publicEntries } from '../entries/public-entries';
import type { PublicRow } from '../entries/public-entries';
import { ENTRY_MODEL } from '../models';
import type { Entry } from '../models';
import { countStats, StatsRow } from './count';
import type { StatsDto } from './stats.dto';

const KEEP_MS = 5 * 60_000;
const MAX_ENTRIES = 50_000;

/**
 * Public figures. A count reads every published entry, which takes many seconds over a slow link,
 * so only the first caller ever waits for one. Later counts run behind the last answer.
 */
@Injectable()
export class StatsService {
  private readonly log = new Logger(StatsService.name);
  private last?: { at: number; stats: StatsDto };
  private counting?: Promise<StatsDto>;

  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async get(): Promise<StatsDto> {
    if (!this.last) return this.refresh();
    if (Date.now() - this.last.at > KEEP_MS) this.refreshInBackground();
    return this.last.stats;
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
    const rows: StatsRow[] = [];
    const cursor = this.entries
      .aggregate<PublicRow>([
        ...publicEntries(),
        { $limit: MAX_ENTRIES },
        { $project: { journalId: 1, 'revision.publication.year': 1, 'revision.content': 1 } },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs })
      .cursor<PublicRow>({ batchSize: 200 });
    for await (const { journalId, revision } of cursor) {
      const year = revision.publication?.year;
      rows.push({
        journalId: journalId ?? null,
        year: typeof year === 'string' ? year : '',
        content: revision.content ?? {},
      });
    }
    return countStats(rows);
  }
}
