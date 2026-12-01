import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { sha256 } from '../common/signing';
import { MAIL_MODEL, MailJob } from '../models';
import { JournalDirectory, People } from '../seams';
import { mayReceive } from './mail-settings';
import { ADMIN_MAILBOX, DIGEST, MailAlerts, verifyJob } from './outbox';
import { WaitingReminders } from './reminders';
import {
  AlertData,
  Email,
  isAlertTemplate,
  renderAlert,
  renderConfirmation,
  renderDigest,
} from './templates';
import { isSingleAddress } from './text';
import { MailTransport, senderAddress } from './transport';

export const MAX_ATTEMPTS = 8;
/** Longer than any single send can take. */
export const LEASE_MS = 10 * 60_000;
const TICK_MS = 15_000;
const REMINDER_EVERY_MS = 60 * 60_000;
const PER_TICK = 50;
const DIGEST_LINES = 30;
const DIGEST_MAX = 500;

type Job = Pick<MailJob, '_id' | 'key' | 'to' | 'template' | 'data' | 'attempts' | 'nextAttemptAt'>;
type Outcome = { state: 'sent' | 'blocked' | 'failed'; reason?: string };

/** One minute, then double each time, to at most an hour. */
export function backoffMs(attempts: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 3_600_000);
}

/** Error codes only. A mail server's message usually repeats the address. */
export function errorCode(err: unknown): string {
  const { code, responseCode } = (err ?? {}) as { code?: unknown; responseCode?: unknown };
  const name = typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? code : 'FAULT';
  return Number.isInteger(responseCode) ? `${name} ${String(responseCode)}` : name;
}

/**
 * Sends queued mail. Several instances can run: a job belongs to the one whose findOneAndUpdate
 * moved its next attempt forward, and a crash frees it when that time passes.
 */
@Injectable()
export class MailWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Mail');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopped = false;
  private remindersDue = 0;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(MAIL_MODEL) private readonly jobs: Model<MailJob>,
    private readonly transport: MailTransport,
    private readonly alerts: MailAlerts,
    private readonly people: People,
    private readonly journals: JournalDirectory,
    private readonly reminders: WaitingReminders,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.mail.mode === 'off') return;
    if (!this.transport.ready) {
      this.logger.warn('REGISTRY_MAIL_HOST is not set. Alerts are queued and not sent.');
      return;
    }
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
    this.transport.close();
  }

  private tick(): void {
    if (this.running || this.stopped) return;
    this.running = this.round()
      .catch((err: unknown) => {
        this.logger.error(`Mail round stopped (${err instanceof Error ? err.name : 'fault'})`);
      })
      .finally(() => {
        this.running = undefined;
      });
  }

  private async round(): Promise<void> {
    if (Date.now() >= this.remindersDue) {
      this.remindersDue = Date.now() + REMINDER_EVERY_MS;
      await this.reminders.run();
    }
    await this.drain();
  }

  /** Works through what is due. Returns how many jobs were taken. */
  async drain(limit = PER_TICK): Promise<number> {
    let taken = 0;
    while (taken < limit && !this.stopped && this.transport.ready) {
      const job = await this.claim();
      if (!job) break;
      taken++;
      await this.handle(job);
    }
    return taken;
  }

  private async claim(): Promise<Job | null> {
    const now = new Date();
    return this.jobs
      .findOneAndUpdate(
        { state: 'queued', nextAttemptAt: { $lte: now }, 'data.hold': { $exists: false } },
        { $inc: { attempts: 1 }, $set: { nextAttemptAt: new Date(now.getTime() + LEASE_MS) } },
        {
          sort: { nextAttemptAt: 1 },
          new: true,
          projection: { key: 1, to: 1, template: 1, data: 1, attempts: 1, nextAttemptAt: 1 },
          maxTimeMS: this.config.mongo.maxTimeMs,
        },
      )
      .lean<Job>();
  }

  private async handle(job: Job): Promise<void> {
    let outcome: Outcome;
    try {
      outcome = await this.deliver(job);
    } catch (err) {
      if (job.attempts < MAX_ATTEMPTS) return this.retry(job, errorCode(err));
      outcome = { state: 'failed', reason: errorCode(err) };
    }
    if (outcome.state !== 'sent')
      this.logger.warn(
        `Job ${String(job._id)} ${outcome.state} (${outcome.reason ?? 'no reason'})`,
      );
    await this.finish(job, outcome);
  }

  private async deliver(job: Job): Promise<Outcome> {
    if (!verifyJob(this.config, job)) return { state: 'failed', reason: 'SIGNATURE' };
    // Reached when a crash used up the last attempt.
    if (job.attempts > MAX_ATTEMPTS) return { state: 'failed', reason: 'ATTEMPTS' };
    if (!(await this.stillReviews(job))) return { state: 'blocked', reason: 'NO_ACCESS' };
    const address = await this.address(job);
    if (!address) return { state: 'blocked', reason: 'NO_ADDRESS' };
    if (!isSingleAddress(address)) return { state: 'blocked', reason: 'BAD_ADDRESS' };
    if (!mayReceive(this.config.mail, address)) return { state: 'blocked', reason: 'NOT_ALLOWED' };

    const email = await this.render(job);
    if (email === 'empty') return { state: 'sent' };
    if (!email) return { state: 'failed', reason: 'TEMPLATE' };
    const domain = senderAddress(this.config.mail.from).split('@')[1] ?? 'localhost';
    await this.transport.send({
      ...email,
      to: address,
      messageId: `<${sha256(`${job.key}|${String(job._id)}`).slice(0, 32)}@${domain}>`,
    });
    return { state: 'sent' };
  }

  /** The only four sources of an address. */
  private async address(job: Job): Promise<string | null> {
    if (job.template === 'confirm-email') return job.to;
    if (job.to === ADMIN_MAILBOX) return this.config.mail.adminMailbox ?? null;
    const [kind, ...rest] = job.to.split(':');
    const id = rest.join(':');
    if (kind === 'journal')
      return (await this.journals.get(id))?.active ? this.journals.alertMailbox(id) : null;
    if (kind !== 'account' || !/^[0-9a-f]{24}$/.test(id)) return null;
    const contact = await this.people.contact(new Types.ObjectId(id));
    return contact && contact.alerts !== 'off' ? contact.email : null;
  }

  /** An alert for a reviewer is dropped when their access has ended since it was queued. */
  private async stillReviews({ to, data }: Job): Promise<boolean> {
    if (data.audience !== 'reviewer' || !to.startsWith('account:')) return true;
    const id = to.slice('account:'.length);
    if ((await this.people.adminIds()).some((admin) => String(admin) === id)) return true;
    if (!data.scope) return false;
    return (await this.journals.grantsFor(new Types.ObjectId(id))).includes(data.scope);
  }

  private async render(job: Job): Promise<Email | 'empty' | null> {
    const origin = this.config.publicOrigin;
    if (job.template === 'confirm-email')
      return this.alerts.isOurLink(job.data.link) ? renderConfirmation(job.data.link) : null;
    if (job.template === DIGEST) {
      const held = await this.held(job);
      if (held.length === 0) return 'empty';
      const items = held
        .slice(0, DIGEST_LINES)
        .flatMap((row) =>
          isAlertTemplate(row.template)
            ? [{ template: row.template, data: row.data as unknown as AlertData }]
            : [],
        );
      return renderDigest(items, held.length, origin);
    }
    if (!isAlertTemplate(job.template)) return null;
    return renderAlert(job.template, job.data as unknown as AlertData, origin);
  }

  private heldFilter(job: Job) {
    return { state: 'queued', to: job.to, 'data.hold': String(job.data.day) };
  }

  private async held(job: Job): Promise<Job[]> {
    const rows = await this.jobs
      .find(this.heldFilter(job), { key: 1, to: 1, template: 1, data: 1 })
      .sort({ createdAt: 1, _id: 1 })
      .limit(DIGEST_MAX)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Job[]>();
    const kept: Job[] = [];
    for (const row of rows)
      if (
        verifyJob(this.config, row) &&
        isAlertTemplate(row.template) &&
        (await this.stillReviews(row))
      )
        kept.push(row);
    return kept;
  }

  private async retry(job: Job, reason: string): Promise<void> {
    const nextAttemptAt = new Date(Date.now() + backoffMs(job.attempts));
    await this.jobs.updateOne(
      { _id: job._id, state: 'queued', nextAttemptAt: job.nextAttemptAt },
      { $set: { nextAttemptAt, lastError: reason } },
      { maxTimeMS: this.config.mongo.maxTimeMs },
    );
  }

  /** Removes the data, and the address of a confirmation, so the table keeps neither. */
  private async finish(job: Job, outcome: Outcome): Promise<void> {
    const now = new Date();
    const set = {
      state: outcome.state,
      data: {},
      ...(outcome.state === 'sent' ? { sentAt: now } : {}),
      ...(outcome.reason ? { lastError: outcome.reason } : {}),
    };
    const { maxTimeMs: maxTimeMS } = this.config.mongo;
    // Kept trying for a moment, because an unmarked row would be sent again.
    for (let attempt = 0; ; attempt++) {
      try {
        if (job.template === DIGEST && outcome.reason !== 'SIGNATURE')
          await this.jobs.updateMany(this.heldFilter(job), { $set: set }, { maxTimeMS });
        await this.jobs.updateOne(
          { _id: job._id, state: 'queued' },
          { $set: job.template === 'confirm-email' ? { ...set, to: 'removed' } : set },
          { maxTimeMS },
        );
        return;
      } catch (err) {
        if (attempt >= 4) throw err;
        await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt));
      }
    }
  }
}
