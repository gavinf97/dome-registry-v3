import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { sign, verify } from '../common/signing';
import { MAIL_MODEL, MailJob } from '../models';
import { Alerts, JournalDirectory, MailTemplate, People } from '../seams';
import { MAIL_SETTINGS } from './mail-settings';
import type { MailSettings } from './mail-settings';
import { alertData, isAlertTemplate } from './templates';
import { isSingleAddress } from './text';

export const DIGEST = 'digest';
export const ADMIN_MAILBOX = 'mailbox:admin';
const DIGEST_MARGIN_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

type Unsigned = Pick<MailJob, 'key' | 'to' | 'template' | 'data'>;

/**
 * Anyone who can reach the database could add a row. A row without a valid signature is never sent.
 * The signature sits in `data.sig` and covers everything that decides what goes to whom.
 */
export function signJob(config: AppConfig, job: Unsigned): MailJob['data'] {
  const data = { ...job.data };
  delete data.sig;
  const { key, to, template } = job;
  return { ...data, sig: sign(config.signingKey, 'mail', { key, to, template, data }) };
}

export function verifyJob(config: AppConfig, job: Unsigned): boolean {
  const { sig, ...data } = job.data ?? {};
  const { key, to, template } = job;
  return verify(config.signingKey, 'mail', { key, to, template, data }, sig);
}

/** The next daily send that is at least a few minutes away. */
export function nextDigest(now: Date, hour: number): Date {
  const at = new Date(now);
  at.setUTCHours(hour, 0, 0, 0);
  while (at.getTime() - now.getTime() < DIGEST_MARGIN_MS) at.setTime(at.getTime() + DAY_MS);
  return at;
}

/**
 * Queues alerts. A row names the account, the journal or the admin mailbox and not an address. The worker looks the
 * address up when it sends, so a changed or removed address takes effect at once. The confirmation
 * email is the one exception, and its address is removed when the row is finished.
 */
@Injectable()
export class MailAlerts extends Alerts {
  private readonly logger = new Logger('Mail');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAIL_SETTINGS) private readonly settings: MailSettings,
    @InjectModel(MAIL_MODEL) private readonly jobs: Model<MailJob>,
    private readonly people: People,
    private readonly journals: JournalDirectory,
  ) {
    super();
  }

  get enabled(): boolean {
    return this.config.mail.mode !== 'off';
  }

  async toAccount(
    accountId: Types.ObjectId,
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
  ): Promise<void> {
    await this.quietly(() => this.queueForAccount(accountId, template, data, key));
  }

  async toReviewers(
    journalId: string | null,
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
  ): Promise<void> {
    await this.quietly(async () => {
      const people = new Map<string, Types.ObjectId>();
      for (const id of await this.people.adminIds()) people.set(String(id), id);
      await this.queueForMailbox(template, data, key);
      const journal = journalId === null ? null : await this.journals.get(journalId);
      if (journalId !== null && journal?.active) {
        for (const id of await this.journals.curatorsOf(journalId)) people.set(String(id), id);
        if (await this.journals.alertMailbox(journalId))
          await this.insert({
            key: `${key}:journal:${journalId}`,
            to: `journal:${journalId}`,
            template,
            data: { ...alertData(data, 'reviewer') },
          });
      }
      for (const id of people.values())
        await this.quietly(() => this.queueForAccount(id, template, data, key, { journalId }));
    });
  }

  async toAdmins(template: MailTemplate, data: Record<string, string>, key: string): Promise<void> {
    await this.quietly(async () => {
      await this.queueForMailbox(template, data, key);
      for (const id of await this.people.adminIds())
        await this.quietly(() =>
          this.queueForAccount(id, template, data, key, { journalId: null }),
        );
    });
  }

  async confirmation(to: string, link: string, key: string): Promise<void> {
    await this.quietly(async () => {
      if (!isSingleAddress(to) || !this.isOurLink(link)) {
        this.logger.warn('A confirmation email was refused');
        return;
      }
      await this.insert({ key: `confirm:${key}`, to, template: 'confirm-email', data: { link } });
    });
  }

  isOurLink(link: unknown): link is string {
    if (typeof link !== 'string' || link.length > 1000 || /\s/.test(link)) return false;
    try {
      const url = new URL(link);
      return url.origin === this.config.publicOrigin && !url.username && !url.password;
    } catch {
      return false;
    }
  }

  /** The mailbox of the admins. Its address is in config and is read again when it is sent. */
  private async queueForMailbox(
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
  ): Promise<void> {
    if (!this.config.mail.adminMailbox) return;
    await this.insert({
      key: `${key}:${ADMIN_MAILBOX}`,
      to: ADMIN_MAILBOX,
      template,
      data: { ...alertData(data, 'reviewer') },
    });
  }

  private async queueForAccount(
    accountId: Types.ObjectId,
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
    reviewing?: { journalId: string | null },
  ): Promise<void> {
    if (!isAlertTemplate(template)) return;
    const contact = await this.people.contact(accountId);
    if (!contact || contact.alerts === 'off') return;
    const job = {
      key: `${key}:${String(accountId)}`,
      to: `account:${String(accountId)}`,
      template,
      data: {
        ...alertData(data, reviewing ? 'reviewer' : 'owner'),
        // Checked again when it is sent, because access can end while an alert waits.
        ...(reviewing ? { scope: reviewing.journalId ?? '' } : {}),
      } as Record<string, string>,
    };
    if (contact.alerts !== 'daily') return this.insert(job);

    const at = nextDigest(new Date(), this.settings.digestHour);
    const day = at.toISOString().slice(0, 10);
    // The daily job first. If it alone is written, it finds nothing and sends nothing.
    await this.insert(
      { key: `${DIGEST}:${String(accountId)}:${day}`, to: job.to, template: DIGEST, data: { day } },
      at,
    );
    await this.insert({ ...job, data: { ...job.data, hold: day } }, at);
  }

  /** A second call with the same key changes nothing. */
  private async insert(job: Unsigned, nextAttemptAt = new Date()): Promise<void> {
    if (!this.enabled) return;
    const { key, to, template } = job;
    try {
      await this.jobs.updateOne(
        { key },
        {
          $setOnInsert: {
            to,
            template,
            data: signJob(this.config, job),
            state: 'queued',
            attempts: 0,
            nextAttemptAt,
            createdAt: new Date(),
          },
        },
        { upsert: true, maxTimeMS: this.config.mongo.maxTimeMs },
      );
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
    }
  }

  private async quietly(work: () => Promise<void>): Promise<void> {
    if (!this.enabled) return;
    try {
      await work();
    } catch (err) {
      // The name only. A database message can hold the row, and the row can hold an address.
      this.logger.error(
        `An alert was not queued (${err instanceof Error ? err.name : 'unknown fault'})`,
      );
    }
  }
}
