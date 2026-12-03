import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { dayOf } from '../copilot/spend.service';
import type { PublicStatus } from '../entries/dto/views';
import { publicStateAt } from '../entries/public-state';
import {
  ACCOUNT_MODEL,
  Account,
  COPILOT_RUN_MODEL,
  CopilotRun,
  ENTRY_MODEL,
  Entry,
  CLAIM_REQUEST_MODEL,
  ClaimRequest,
  JOURNAL_REQUEST_MODEL,
  JournalRequest,
  MAIL_MODEL,
  MailJob,
  REVISION_MODEL,
  Revision,
  SPEND_DAY_MODEL,
  SpendDay,
} from '../models';
import { JournalDirectory, People } from '../seams';
import { AuditListing } from './audit-listing.service';
import type { OverviewCopilotDto, OverviewDto, OverviewMailDto } from './dto';

const KEEP_MS = 30_000;
const DAY_MS = 86_400_000;
const ACTIVITY = 10;

interface StateRow {
  _id: PublicStatus;
  n: number;
  flagged: number;
  requests: number;
  oldest: Date | null;
}

/** What an admin needs to see first. Counts only, and no address. */
@Injectable()
export class OverviewService {
  private kept?: { until: number; overview: Promise<OverviewDto> };

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @InjectModel(JOURNAL_REQUEST_MODEL) private readonly requests: Model<JournalRequest>,
    @InjectModel(CLAIM_REQUEST_MODEL) private readonly claims: Model<ClaimRequest>,
    @InjectModel(COPILOT_RUN_MODEL) private readonly runs: Model<CopilotRun>,
    @InjectModel(SPEND_DAY_MODEL) private readonly days: Model<SpendDay>,
    @InjectModel(MAIL_MODEL) private readonly jobs: Model<MailJob>,
    private readonly people: People,
    private readonly journals: JournalDirectory,
    private readonly audit: AuditListing,
  ) {}

  get(): Promise<OverviewDto> {
    if (!this.kept || this.kept.until < Date.now()) {
      const kept = { until: Date.now() + KEEP_MS, overview: this.build() };
      this.kept = kept;
      kept.overview.catch(() => {
        if (this.kept === kept) this.kept = undefined;
      });
    }
    return this.kept.overview;
  }

  private get ms(): number {
    return this.config.mongo.maxTimeMs;
  }

  private async build(): Promise<OverviewDto> {
    const now = new Date();
    const [
      states,
      openJournalRequests,
      openClaimRequests,
      accounts,
      admins,
      curators,
      activity,
      copilot,
      mail,
    ] = await Promise.all([
      this.states(),
      this.requests.countDocuments({ state: 'open' }).maxTimeMS(this.ms),
      this.claims.countDocuments({ state: 'open' }).maxTimeMS(this.ms),
      this.accountCounts(now),
      this.people.adminIds(),
      this.curators(),
      this.audit.recent(ACTIVITY),
      this.copilot(now),
      this.mail(),
    ]);
    const count = (state: PublicStatus): number => states.find((s) => s._id === state)?.n ?? 0;
    const sum = (key: 'flagged' | 'requests'): number => states.reduce((n, s) => n + s[key], 0);
    const oldest = states.find((s) => s._id === 'submitted')?.oldest;
    return {
      entries: {
        draft: count('draft'),
        submitted: count('submitted'),
        rejected: count('rejected'),
        published: count('published'),
        removed: count('removed'),
        flagged: sum('flagged'),
      },
      oldestWaitingDays: oldest
        ? Math.max(0, Math.floor((now.getTime() - oldest.getTime()) / DAY_MS))
        : null,
      removalRequests: sum('requests'),
      openJournalRequests,
      openClaimRequests,
      ...accounts,
      admins: admins.length,
      curators,
      activity,
      copilot,
      mail,
      generated: now,
    };
  }

  /** The same states as the list of entries, so the two always agree. */
  private states(): Promise<StateRow[]> {
    const isSet = (path: string) => ({ $cond: [{ $eq: [{ $type: path }, 'object'] }, 1, 0] });
    return this.entries
      .aggregate<StateRow>([
        {
          $match: {
            purgedAt: { $exists: false },
            $or: [{ workingRevisionId: { $ne: null } }, { publishedRevisionId: { $ne: null } }],
          },
        },
        {
          $project: {
            withdrawn: 1,
            flag: 1,
            withdrawalRequested: 1,
            workingRevisionId: 1,
            publishedRevisionId: 1,
          },
        },
        {
          $lookup: {
            from: this.revisions.collection.name,
            let: { id: '$workingRevisionId' },
            pipeline: [
              { $match: { $expr: { $eq: ['$_id', '$$id'] } } },
              { $project: { state: 1, submittedAt: 1 } },
            ],
            as: 'open',
          },
        },
        { $addFields: { open: { $arrayElemAt: ['$open', 0] } } },
        { $addFields: { status: publicStateAt('open') } },
        {
          $group: {
            _id: '$status',
            n: { $sum: 1 },
            flagged: { $sum: isSet('$flag') },
            requests: { $sum: isSet('$withdrawalRequested') },
            oldest: { $min: '$open.submittedAt' },
          },
        },
      ])
      .option({ maxTimeMS: this.ms })
      .exec();
  }

  private async accountCounts(
    now: Date,
  ): Promise<Pick<OverviewDto, 'accounts' | 'newAccounts30d' | 'suspended'>> {
    const live = { deletedAt: { $exists: false } };
    const since = new Date(now.getTime() - 30 * DAY_MS);
    const [accounts, newAccounts30d, suspended] = await Promise.all([
      this.accounts.countDocuments(live).maxTimeMS(this.ms),
      this.accounts.countDocuments({ ...live, createdAt: { $gte: since } }).maxTimeMS(this.ms),
      this.accounts.countDocuments({ ...live, suspended: true }).maxTimeMS(this.ms),
    ]);
    return { accounts, newAccounts30d, suspended };
  }

  /** People who can review now. A grant that does not count, or a closed account, is left out. */
  private async curators(): Promise<number> {
    const ids = [...(await this.journals.curators()).keys()];
    if (!ids.length) return 0;
    return this.accounts
      .countDocuments({
        _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
        suspended: { $ne: true },
        deletedAt: { $exists: false },
      })
      .maxTimeMS(this.ms);
  }

  private async copilot(now: Date): Promise<OverviewCopilotDto> {
    const today = dayOf(now);
    const month = { startedAt: { $gte: new Date(now.getTime() - 30 * DAY_MS) } };
    const [runsToday, runs30d, failed30d, spent] = await Promise.all([
      this.runs.countDocuments({ startedAt: { $gte: new Date(today) } }).maxTimeMS(this.ms),
      this.runs.countDocuments(month).maxTimeMS(this.ms),
      this.runs.countDocuments({ ...month, state: 'failed' }).maxTimeMS(this.ms),
      this.days.findById(today).maxTimeMS(this.ms).lean<SpendDay>(),
    ]);
    return {
      runsToday,
      runs30d,
      failed30d,
      spentTodayUsd: Number((spent?.reservedUsd ?? 0).toFixed(4)),
      capUsd: this.config.copilot.dailySpendCapUsd,
    };
  }

  private async mail(): Promise<OverviewMailDto> {
    const count = (state: MailJob['state']) =>
      this.jobs.countDocuments({ state }).maxTimeMS(this.ms).exec();
    const [waiting, failed, blocked, last] = await Promise.all([
      count('queued'),
      count('failed'),
      count('blocked'),
      this.jobs
        // A reminder leaves a row to nobody, which is a mark and not an email.
        .findOne({ state: 'sent', to: { $ne: 'nobody' }, sentAt: { $type: 'date' } })
        .select({ _id: 0, sentAt: 1 })
        .sort({ sentAt: -1 })
        .maxTimeMS(this.ms)
        .lean<Pick<MailJob, 'sentAt'>>(),
    ]);
    const { mode } = this.config.mail;
    return { waiting, failed, blocked, lastSentAt: last?.sentAt ?? null, mode };
  }
}
