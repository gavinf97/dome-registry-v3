import { Inject, Injectable } from '@nestjs/common';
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

const KEEP_MS = 60_000;
const MAX_ENTRIES = 50_000;

/** Public figures. Counted at most once a minute. */
@Injectable()
export class StatsService {
  private cached?: { until: number; stats: Promise<StatsDto> };

  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get(): Promise<StatsDto> {
    if (!this.cached || this.cached.until < Date.now()) {
      const stats = this.count();
      const cached = { until: Date.now() + KEEP_MS, stats };
      this.cached = cached;
      stats.catch(() => {
        if (this.cached === cached) this.cached = undefined;
      });
    }
    return this.cached.stats;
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
