import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, Entry, MAIL_MODEL, MailJob, REVISION_MODEL, Revision } from '../models';
import { Alerts, JournalDirectory } from '../seams';
import { MAIL_SETTINGS } from './mail-settings';
import type { MailSettings } from './mail-settings';

const DAY_MS = 86_400_000;
const BATCH = 100;

type Waiting = Pick<Revision, '_id' | 'entryId' | 'submittedAt' | 'publication'>;
type Subject = Pick<Entry, '_id' | 'shortid' | 'journalId' | 'workingRevisionId'>;

/** One reminder for each submission that has waited too long. Safe to run in several instances. */
@Injectable()
export class WaitingReminders {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAIL_SETTINGS) private readonly settings: MailSettings,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    @InjectModel(MAIL_MODEL) private readonly jobs: Model<MailJob>,
    private readonly alerts: Alerts,
    private readonly journals: JournalDirectory,
  ) {}

  async run(now = new Date()): Promise<void> {
    if (this.config.mail.mode === 'off') return;
    const before = new Date(now.getTime() - this.settings.reminderDays * DAY_MS);
    let after: Types.ObjectId | undefined;
    for (;;) {
      const waiting = await this.revisions
        .find(
          {
            state: 'submitted',
            submittedAt: { $lte: before },
            ...(after ? { _id: { $gt: after } } : {}),
          },
          { entryId: 1, submittedAt: 1, 'publication.title': 1 },
        )
        .sort({ _id: 1 })
        .limit(BATCH)
        .maxTimeMS(this.config.mongo.maxTimeMs)
        .lean<Waiting[]>();
      if (waiting.length === 0) return;
      after = waiting.at(-1)!._id;
      await this.remind(waiting, now);
      if (waiting.length < BATCH) return;
    }
  }

  private async remind(waiting: Waiting[], now: Date): Promise<void> {
    const { maxTimeMs } = this.config.mongo;
    const done = await this.jobs
      .find({ key: { $in: waiting.map(markerKey) } }, { key: 1 })
      .limit(waiting.length)
      .maxTimeMS(maxTimeMs)
      .lean<{ key: string }[]>();
    const reminded = new Set(done.map((row) => row.key));
    const due = waiting.filter((revision) => !reminded.has(markerKey(revision)));
    if (due.length === 0) return;

    const subjects = await this.entries
      .find(
        {
          _id: { $in: due.map((revision) => revision.entryId) },
          workingRevisionId: { $in: due.map((revision) => revision._id) },
          purgedAt: { $exists: false },
          withdrawn: { $exists: false },
        },
        { shortid: 1, journalId: 1, workingRevisionId: 1 },
      )
      .limit(due.length)
      .maxTimeMS(maxTimeMs)
      .lean<Subject[]>();
    const names = await this.journals.names([
      ...new Set(subjects.flatMap((entry) => (entry.journalId ? [entry.journalId] : []))),
    ]);

    for (const revision of due) {
      const entry = subjects.find(
        (candidate) => String(candidate.workingRevisionId) === String(revision._id),
      );
      if (!entry) continue;
      const days = Math.floor((now.getTime() - revision.submittedAt!.getTime()) / DAY_MS);
      const key = markerKey(revision);
      await this.alerts.toReviewers(
        entry.journalId,
        'waiting-reminder',
        {
          entry: entry.shortid,
          title: revision.publication?.title ?? '',
          journal: (entry.journalId && names.get(entry.journalId)) || '',
          days: String(days),
        },
        key,
      );
      await this.mark(key, now);
    }
  }

  /**
   * Written after the alerts, so a crash repeats them and their own keys stop a second email.
   * Without it, a curator who joins later would be reminded about old work.
   */
  private async mark(key: string, now: Date): Promise<void> {
    try {
      await this.jobs.updateOne(
        { key },
        {
          $setOnInsert: {
            to: 'nobody',
            template: 'waiting-reminder',
            data: {},
            state: 'sent',
            attempts: 0,
            nextAttemptAt: now,
            createdAt: now,
            sentAt: now,
          },
        },
        { upsert: true, maxTimeMS: this.config.mongo.maxTimeMs },
      );
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
    }
  }
}

const markerKey = (revision: Waiting): string =>
  `waiting:${String(revision._id)}:${revision.submittedAt!.getTime()}`;
