import { Logger } from '@nestjs/common';
import { Connection, Model, Types } from 'mongoose';
import { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, Entry, MAIL_MODEL, MailJob, REVISION_MODEL, Revision } from '../models';
import { JournalDirectory, People } from '../seams';
import { clearTestDb, openTestDb } from '../testing/db';
import { LEASE_MS, MAX_ATTEMPTS, MailWorker } from './mail.worker';
import { MailAlerts, signJob } from './outbox';
import { WaitingReminders } from './reminders';
import { MailTransport, OutgoingMail } from './transport';

const OWNER = new Types.ObjectId();
const CURATOR = new Types.ObjectId();
const ADMIN = new Types.ObjectId();

class FakeTransport extends MailTransport {
  ready = true;
  sent: OutgoingMail[] = [];
  calls = 0;
  fail?: Error;
  delay = 0;
  async send(mail: OutgoingMail): Promise<void> {
    this.calls++;
    if (this.delay) await new Promise((resolve) => setTimeout(resolve, this.delay));
    if (this.fail) throw this.fail;
    this.sent.push(mail);
  }
  close(): void {}
}

type Contact = { email: string; alerts: 'immediate' | 'daily' | 'off' } | null;

describe('mail', () => {
  let db: Connection;
  let jobs: Model<MailJob>;
  let contacts: Map<string, Contact>;
  let mailbox: string | null;
  let curators: Types.ObjectId[];
  let transport: FakeTransport;
  let config: AppConfig;
  let alerts: MailAlerts;
  let reminders: WaitingReminders;
  const logged: string[] = [];

  const people = {
    contact: (id: Types.ObjectId) => Promise.resolve(contacts.get(String(id)) ?? null),
    adminIds: () => Promise.resolve([ADMIN]),
    publicNames: () => Promise.resolve(new Map()),
  } as unknown as People;
  const journals = {
    get: (id: string) => Promise.resolve({ id, name: 'Test Journal', active: id === 'j1' }),
    names: () => Promise.resolve(new Map([['j1', 'Test Journal']])),
    curatorsOf: () => Promise.resolve(curators),
    alertMailbox: () => Promise.resolve(mailbox),
    grantsFor: (id: Types.ObjectId) =>
      Promise.resolve(curators.some((curator) => curator.equals(id)) ? ['j1'] : []),
  } as unknown as JournalDirectory;
  const settings = { reminderDays: 7, digestHour: 6 };

  const worker = (t: MailTransport = transport): MailWorker =>
    new MailWorker(config, jobs, t, alerts, people, journals, reminders);
  const rows = () => jobs.find().sort({ _id: 1 }).lean<MailJob[]>();
  const makeDue = () =>
    jobs.updateMany({ state: 'queued' }, { $set: { nextAttemptAt: new Date(0) } });

  beforeAll(async () => {
    db = await openTestDb();
    jobs = db.model<MailJob>(MAIL_MODEL);
    for (const level of ['log', 'warn', 'error'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation((...message: unknown[]) => {
        logged.push(String(message));
      });
  });
  afterAll(() => db.close());

  beforeEach(async () => {
    await clearTestDb(db);
    logged.length = 0;
    contacts = new Map<string, Contact>([
      [String(OWNER), { email: 'owner@example.org', alerts: 'immediate' }],
      [String(CURATOR), { email: 'curator@example.org', alerts: 'immediate' }],
      [String(ADMIN), { email: 'admin@example.org', alerts: 'immediate' }],
    ]);
    mailbox = 'office@example.org';
    curators = [CURATOR];
    transport = new FakeTransport();
    config = {
      publicOrigin: 'http://localhost:8180',
      signingKey: 's'.repeat(64),
      mongo: { maxTimeMs: 5000 },
      mail: {
        mode: 'allowlist',
        host: 'mailpit',
        port: 1025,
        from: 'DOME Registry <noreply@example.org>',
        allowlist: [
          'owner@example.org',
          'curator@example.org',
          'admin@example.org',
          'office@example.org',
        ],
      },
    } as unknown as AppConfig;
    alerts = new MailAlerts(config, settings, jobs, people, journals);
    reminders = new WaitingReminders(
      config,
      settings,
      db.model<Entry>(ENTRY_MODEL),
      db.model<Revision>(REVISION_MODEL),
      jobs,
      alerts,
      journals,
    );
  });

  it('queues once for one key and stores no address', async () => {
    const data = { entry: 'abc', title: 'A paper', text: 'manuscript text' };
    await Promise.all(
      Array.from({ length: 6 }, () => alerts.toAccount(OWNER, 'approved', data, 'k1')),
    );
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(JSON.stringify(all)).not.toMatch(/example\.org|manuscript/);
    await worker().drain();
    expect(transport.sent.map((m) => m.to)).toEqual(['owner@example.org']);
    expect(await rows()).toMatchObject([{ state: 'sent', data: {}, attempts: 1 }]);
  });

  it('writes to the curators, the mailbox and the admins of an active journal', async () => {
    await alerts.toReviewers('j1', 'new-submission', { entry: 'abc', title: 'T' }, 'k');
    await worker().drain();
    expect(transport.sent.map((m) => m.to).sort()).toEqual([
      'admin@example.org',
      'curator@example.org',
      'office@example.org',
    ]);
  });

  describe('the mailbox of the admins', () => {
    const boxed = (allowed = true) => {
      config = {
        ...config,
        mail: {
          ...config.mail,
          adminMailbox: 'team@example.org',
          allowlist: [...config.mail.allowlist, ...(allowed ? ['team@example.org'] : [])],
        },
      };
      alerts = new MailAlerts(config, settings, jobs, people, journals);
    };
    const sentTo = () => transport.sent.map((m) => m.to).sort();

    it('gets new submissions, once for a key, and the row holds no address', async () => {
      boxed();
      for (let i = 0; i < 2; i++)
        await alerts.toReviewers(null, 'new-submission', { entry: 'abc' }, 'k');
      expect(JSON.stringify(await rows())).not.toContain('example.org');
      await worker().drain();
      expect(sentTo()).toEqual(['admin@example.org', 'team@example.org']);
    });

    it('gets what is for admins only, and curators do not', async () => {
      boxed();
      await alerts.toAdmins('journal-requested', { journal: 'Asked' }, 'r');
      await alerts.toAdmins('account-created', {}, 'account-created:2026-12-01T10');
      await alerts.toAdmins('account-created', {}, 'account-created:2026-12-01T10');
      await worker().drain();
      expect(sentTo()).toEqual([
        'admin@example.org',
        'admin@example.org',
        'team@example.org',
        'team@example.org',
      ]);
      expect(transport.sent[0]!.text).toContain('Asked');
    });

    it('follows the allow list and the setting at the time it is sent', async () => {
      boxed(false);
      await alerts.toReviewers(null, 'new-submission', { entry: 'abc' }, 'k');
      await worker().drain();
      expect(sentTo()).toEqual(['admin@example.org']);
      boxed();
      await alerts.toReviewers(null, 'new-submission', { entry: 'abc' }, 'k2');
      config = { ...config, mail: { ...config.mail, adminMailbox: undefined } };
      await worker().drain();
      expect(sentTo()).not.toContain('team@example.org');
      expect((await rows()).filter((r) => r.to === 'mailbox:admin').map((r) => r.state)).toEqual([
        'blocked',
        'blocked',
      ]);
    });

    it('refuses a row for it that somebody added', async () => {
      boxed();
      await jobs.create({
        key: 'forged',
        to: 'mailbox:admin',
        template: 'message',
        data: { entry: 'abc', sig: '0'.repeat(64) },
        nextAttemptAt: new Date(0),
        createdAt: new Date(),
      });
      await worker().drain();
      expect(transport.sent).toEqual([]);
    });

    it('is not used when it is not set', async () => {
      await alerts.toAdmins('journal-requested', {}, 'r');
      expect((await rows()).map((r) => r.to)).toEqual([`account:${String(ADMIN)}`]);
    });

    it('still sends alerts that an earlier version queued', async () => {
      await alerts.toAccount(OWNER, 'changes-requested', { entry: 'abc' }, 'old1');
      await alerts.toAccount(OWNER, 'withdrawn', { entry: 'abc' }, 'old2');
      await worker().drain();
      expect(transport.sent).toHaveLength(2);
    });
  });

  it.each([['closed'], [null]])('writes to admins only for the journal %p', async (journal) => {
    await alerts.toReviewers(journal, 'new-submission', { entry: 'abc' }, 'k');
    await worker().drain();
    expect(transport.sent.map((m) => m.to)).toEqual(['admin@example.org']);
  });

  it('never sends outside the allowlist', async () => {
    contacts.set(String(OWNER), { email: 'stranger@example.com', alerts: 'immediate' });
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k1');
    await alerts.confirmation('stranger@example.com', 'http://localhost:8180/c?t=1', 'k2');
    mailbox = 'stranger@example.com';
    await alerts.toReviewers('j1', 'new-submission', { entry: 'abc' }, 'k3');
    contacts.clear();
    await worker().drain();
    expect(transport.calls).toBe(0);
    const all = await rows();
    expect(all.every((row) => row.state === 'blocked')).toBe(true);
    expect(JSON.stringify(all)).not.toContain('stranger');
    expect(logged.join()).not.toContain('stranger');
  });

  it('stores nothing and sends nothing when mail is off', async () => {
    config.mail.mode = 'off';
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k1');
    await alerts.toReviewers('j1', 'new-submission', { entry: 'abc' }, 'k2');
    await alerts.confirmation('owner@example.org', 'http://localhost:8180/c', 'k3');
    await reminders.run();
    expect(await rows()).toHaveLength(0);
  });

  it('uses the address held when it sends, and stops when the address is gone', async () => {
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k1');
    contacts.set(String(OWNER), { email: 'curator@example.org', alerts: 'immediate' });
    await worker().drain();
    expect(transport.sent[0]!.to).toBe('curator@example.org');
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k2');
    contacts.delete(String(OWNER));
    await worker().drain();
    expect(transport.calls).toBe(1);
  });

  it('respects the off setting, also when it changes after queueing', async () => {
    contacts.set(String(OWNER), { email: 'owner@example.org', alerts: 'off' });
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k1');
    expect(await rows()).toHaveLength(0);
    contacts.set(String(OWNER), { email: 'owner@example.org', alerts: 'immediate' });
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k2');
    contacts.set(String(OWNER), { email: 'owner@example.org', alerts: 'off' });
    await worker().drain();
    expect(transport.calls).toBe(0);
  });

  it('gathers daily alerts into one email', async () => {
    contacts.set(String(OWNER), { email: 'owner@example.org', alerts: 'daily' });
    await alerts.toAccount(OWNER, 'approved', { entry: 'a', title: 'First <b>' }, 'k1');
    await alerts.toAccount(OWNER, 'message', { entry: 'b', title: 'Second' }, 'k2');
    await worker().drain();
    expect(transport.calls).toBe(0);
    await makeDue();
    await Promise.all([worker().drain(), worker().drain(), worker().drain()]);
    expect(transport.calls).toBe(1);
    expect(transport.sent[0]!.subject).toBe('2 updates in DOME Registry');
    expect(transport.sent[0]!.html).toContain('First &lt;b&gt;');
    expect((await rows()).map((row) => row.state)).toEqual(['sent', 'sent', 'sent']);
    await makeDue();
    await worker().drain();
    expect(transport.calls).toBe(1);
  });

  it('drops a waiting alert when review access has ended', async () => {
    contacts.delete(String(ADMIN));
    mailbox = null;
    await alerts.toReviewers('j1', 'new-submission', { entry: 'a', title: 'Private' }, 'k1');
    contacts.set(String(CURATOR), { email: 'curator@example.org', alerts: 'daily' });
    await alerts.toReviewers('j1', 'new-submission', { entry: 'b', title: 'Private' }, 'k2');
    curators = [];
    await makeDue();
    await worker().drain();
    expect(transport.calls).toBe(0);
  });

  it('does not send one job from two workers', async () => {
    for (let i = 0; i < 12; i++)
      await alerts.toAccount(OWNER, 'approved', { entry: `e${i}` }, `k${i}`);
    transport.delay = 10;
    await Promise.all(Array.from({ length: 4 }, () => worker().drain()));
    expect(transport.sent).toHaveLength(12);
    expect(new Set(transport.sent.map((m) => m.messageId)).size).toBe(12);
  });

  it('keeps a job away from others until its lease ends', async () => {
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k');
    const before = Date.now();
    const stuck = new FakeTransport();
    let release = (): void => {};
    stuck.send = () => new Promise((resolve) => (release = resolve));
    const first = worker(stuck).drain();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await worker().drain()).toBe(0);
    const [row] = await rows();
    expect(row!.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + LEASE_MS);
    release();
    await first;
    expect((await rows())[0]!.state).toBe('sent');
  });

  it('tries again later after a fault, then gives up', async () => {
    transport.fail = Object.assign(new Error('no such user owner@example.org'), { code: 'ECONN' });
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k');
    await worker().drain();
    const [row] = await rows();
    expect(row).toMatchObject({ state: 'queued', attempts: 1, lastError: 'ECONN' });
    expect(row!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 50_000);
    for (let i = 1; i < MAX_ATTEMPTS + 2; i++) {
      await makeDue();
      await worker().drain(1);
    }
    expect(await rows()).toMatchObject([{ state: 'failed', attempts: MAX_ATTEMPTS }]);
    expect(transport.calls).toBe(MAX_ATTEMPTS);
    expect(logged.join()).not.toContain('example.org');
    expect(JSON.stringify(await rows())).not.toContain('example.org');
  });

  it('does not send a row that the service did not write', async () => {
    const base = { attempts: 0, nextAttemptAt: new Date(0), createdAt: new Date() };
    const job = {
      key: 'a',
      to: 'owner@example.org',
      template: 'confirm-email',
      data: { link: 'http://localhost:8180/x' },
    };
    await jobs.create({ ...base, ...job });
    await jobs.create({
      ...base,
      ...job,
      key: 'b',
      data: signJob({ ...config, signingKey: 'x'.repeat(64) }, { ...job, key: 'b' }),
    });
    const signed = signJob(config, { ...job, key: 'c' });
    await jobs.create({ ...base, ...job, key: 'c', to: 'admin@example.org', data: signed });
    await jobs.create({
      ...base,
      ...job,
      key: 'd',
      data: { ...signJob(config, { ...job, key: 'd' }), link: 'http://localhost:8180/y' },
    });
    await worker().drain();
    expect(transport.calls).toBe(0);
    expect((await rows()).map((row) => row.state)).toEqual([
      'failed',
      'failed',
      'failed',
      'failed',
    ]);
  });

  it('sends a confirmation only to one address and only with a link to this site', async () => {
    const link = 'http://localhost:8180/confirm-email?token=abc';
    await alerts.confirmation('owner@example.org', link, 'ok');
    await alerts.confirmation('owner@example.org\r\nBcc: x@example.org', link, 'n1');
    await alerts.confirmation('owner@example.org, x@example.org', link, 'n2');
    await alerts.confirmation('owner@example.org', 'http://evil.example/confirm', 'n3');
    await alerts.confirmation('owner@example.org', 'http://localhost:8180@evil.example/', 'n4');
    await alerts.confirmation('owner@example.org', 'javascript:alert(1)', 'n5');
    await worker().drain();
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]!.text).toContain(link);
    const all = await rows();
    expect(all).toMatchObject([{ to: 'removed', data: {}, state: 'sent' }]);
    expect(JSON.stringify(all)).not.toContain('token');
  });

  it('never throws for a fault', async () => {
    const broken = new MailAlerts(
      config,
      settings,
      jobs,
      {
        contact: () => Promise.reject(new Error('x')),
        adminIds: () => Promise.reject(new Error('x')),
      } as unknown as People,
      journals,
    );
    await broken.toAccount(OWNER, 'approved', {}, 'k');
    await broken.toReviewers('j1', 'approved', {}, 'k');
    expect(logged.join()).toContain('An alert was not queued');
  });

  it('stops taking work on shutdown and starts no timer when mail is off', async () => {
    await alerts.toAccount(OWNER, 'approved', { entry: 'abc' }, 'k');
    const w = worker();
    w.onApplicationBootstrap();
    await w.onApplicationShutdown();
    expect(await w.drain()).toBe(0);
    config.mail.mode = 'off';
    const off = worker();
    off.onApplicationBootstrap();
    expect((off as unknown as { timer?: unknown }).timer).toBeUndefined();
  });

  describe('waiting reminder', () => {
    const DAY = 86_400_000;
    async function entry(days: number, state = 'submitted', over: object = {}): Promise<void> {
      const _id = new Types.ObjectId();
      const rev = new Types.ObjectId();
      const at = new Date(Date.now() - days * DAY);
      await db.model(ENTRY_MODEL).create({
        _id,
        shortid: String(_id),
        uuid: String(_id),
        journalId: 'j1',
        workingRevisionId: rev,
        createdAt: at,
        updatedAt: at,
        ...over,
      });
      await db.model(REVISION_MODEL).create({
        _id: rev,
        entryId: _id,
        state,
        schemaVersion: '1.0.0',
        publication: { title: 'Old paper' },
        content: {},
        score: {},
        createdAt: at,
        updatedAt: at,
        submittedAt: at,
      });
    }

    it('is sent once for each person, whatever runs again', async () => {
      await entry(9);
      await entry(2);
      await entry(9, 'draft');
      await entry(9, 'submitted', { withdrawn: { by: ADMIN, at: new Date(), reason: 'x' } });
      await Promise.all([reminders.run(), reminders.run()]);
      await worker().drain();
      const sent = transport.sent.length;
      expect(sent).toBe(3);
      expect(transport.sent[0]!.text).toContain('It has waited for 9 days.');
      const late = new Types.ObjectId();
      contacts.set(String(late), { email: 'owner@example.org', alerts: 'immediate' });
      curators = [CURATOR, late];
      await reminders.run(new Date(Date.now() + 3 * 3_600_000));
      await worker().drain();
      expect(transport.sent).toHaveLength(sent);
    });

    it('covers more than one batch', async () => {
      curators = [];
      mailbox = null;
      for (let i = 0; i < 103; i++) await entry(9);
      await reminders.run();
      expect(await jobs.countDocuments({ to: /^account:/ })).toBe(103);
    });
  });
});
