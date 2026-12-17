import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, Entry, REVISION_MODEL, Revision } from '../models';
import { AuditLog } from '../seams';
import { SubmitWriter } from './submit-writer';

const DAY_MS = 86_400_000;
/** How long a draft is kept after its last change. The privacy page gives the same time. */
export const KEEP_DRAFT_DAYS = 365;
const BATCH = 100;

/**
 * Discards drafts that nobody has changed for a year, as their author could by hand.
 * Only entries that were never published and never sent for review. Safe to run in several instances.
 */
@Injectable()
export class DraftExpiry implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DraftExpiry.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<unknown>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    private readonly submits: SubmitWriter,
    private readonly audit: AuditLog,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => this.tick(), DAY_MS);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  private tick(): void {
    this.running ??= this.run()
      .catch((err: unknown) => {
        this.logger.error(
          `Old drafts were not checked (${err instanceof Error ? err.name : 'fault'})`,
        );
      })
      .finally(() => {
        this.running = undefined;
      });
  }

  /** Returns how many drafts were discarded. */
  async run(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - KEEP_DRAFT_DAYS * DAY_MS);
    let after: Types.ObjectId | undefined;
    let discarded = 0;
    for (;;) {
      const old = await this.revisions
        .find({
          state: 'draft',
          updatedAt: { $lte: before },
          ...(after ? { _id: { $gt: after } } : {}),
        })
        .sort({ _id: 1 })
        .limit(BATCH)
        .maxTimeMS(this.config.mongo.maxTimeMs)
        .lean<Revision[]>();
      for (const draft of old) if (await this.expire(draft, before)) discarded++;
      if (old.length < BATCH) break;
      after = old.at(-1)!._id;
    }
    if (discarded) this.logger.log(`Discarded ${discarded} drafts unchanged for a year`);
    return discarded;
  }

  private async expire(draft: Revision, before: Date): Promise<boolean> {
    const entry = await this.entries
      .findOne({
        _id: draft.entryId,
        workingRevisionId: draft._id,
        publishedRevisionId: null,
        publishedVersions: 0,
        sentAt: { $exists: false },
        purgedAt: { $exists: false },
        withdrawn: { $exists: false },
        locked: { $ne: true },
        // A new owner, for example, also counts as a change.
        updatedAt: { $lte: before },
      })
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Entry>();
    const cleared = entry && (await this.submits.drop(entry, draft));
    if (!cleared) return false;
    await this.audit.append({
      stream: String(cleared._id),
      actor: null,
      actorRole: 'system',
      action: 'discarded',
      isPublic: false,
      revisionId: draft._id,
      detail: { unchangedDays: KEEP_DRAFT_DAYS },
    });
    return true;
  }
}
