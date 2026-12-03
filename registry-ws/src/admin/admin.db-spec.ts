/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- response bodies are untyped */
import { ConflictException, Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { NextFunction, Response } from 'express';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { APP_CONFIG } from '../config/configuration';
import { MODELS } from '../database/database.module';
import {
  ACCOUNT_MODEL,
  AUDIT_MODEL,
  COPILOT_RUN_MODEL,
  ENTRY_MODEL,
  JOURNAL_REQUEST_MODEL,
  MAIL_MODEL,
  REVISION_MODEL,
  SPEND_DAY_MODEL,
} from '../models';
import { ActorRequest, AuditLog, Alerts, JournalDirectory, People } from '../seams';
import { ReviewViews, ReviewActions } from '../review/ports';
import { buildOpenApi, setupApp } from '../setup';
import { clearTestDb, openTestDb } from '../testing/db';
import { AdminModule } from './admin.module';
import { OverviewService } from './overview.service';
import {
  AccountEntries,
  AccountsAdmin,
  AdminEntryWriter,
  ClaimRequestsAdmin,
  GrantsAdmin,
  JournalAdmin,
  JournalRequestsAdmin,
} from './ports';

const ADMIN = new Types.ObjectId();
const CURATOR = new Types.ObjectId();
const OWNER = new Types.ObjectId();
const ACCOUNT = String(new Types.ObjectId());

const fn = () => jest.fn().mockResolvedValue({ ok: true });
const writer = { lock: fn(), transfer: fn(), setJournal: fn(), assign: fn(), purge: fn() };
const accounts = { search: fn(), detail: fn(), setSuspended: fn() };
const owned = { ownedBy: jest.fn().mockResolvedValue({ items: [] }) };
const journals = { list: fn(), create: fn(), update: fn() };
const grants = { list: fn(), listFor: fn(), grant: fn(), revoke: fn() };
const requests = { list: fn(), decide: fn() };
const claimRequests = { list: fn(), decide: fn() };
const audit = { append: jest.fn(), read: jest.fn() };
const curatorOf = new Map<string, string[]>();

const provide = (token: unknown, useValue: object) => ({ provide: token as string, useValue });
const providers = [
  provide(APP_CONFIG, {
    mongo: { maxTimeMs: 5000 },
    copilot: { dailySpendCapUsd: 2 },
    mail: { mode: 'allowlist' },
  }),
  provide(AdminEntryWriter, writer),
  provide(AccountsAdmin, accounts),
  provide(AccountEntries, owned),
  provide(JournalAdmin, journals),
  provide(GrantsAdmin, grants),
  provide(JournalRequestsAdmin, requests),
  provide(ClaimRequestsAdmin, claimRequests),
  provide(AuditLog, audit),
  provide(Alerts, {}),
  provide(ReviewActions, {}),
  provide(ReviewViews, {}),
  provide(People, {
    adminIds: () => Promise.resolve([ADMIN]),
    publicNames: (ids: Types.ObjectId[]) =>
      Promise.resolve(
        new Map(ids.map((id) => [String(id), { id: String(id), name: 'A registered user' }])),
      ),
  }),
  provide(JournalDirectory, {
    grantsFor: (id: Types.ObjectId) => Promise.resolve(curatorOf.get(String(id)) ?? []),
    curators: () => Promise.resolve(curatorOf),
    names: (ids: string[]) => Promise.resolve(new Map(ids.map((id) => [id, `Journal ${id}`]))),
  }),
];

@Global()
@Module({ providers, exports: providers.map((p) => p.provide) })
class Seams {}

@Global()
@Module({ imports: [MongooseModule.forFeature(MODELS)], exports: [MongooseModule] })
class Models {}

type Method = 'get' | 'post' | 'patch' | 'delete';

describe('admin', () => {
  let db: Connection;
  let app: NestExpressApplication;

  const as = (id: Types.ObjectId | null, method: Method, path: string) => {
    const call = request(app.getHttpServer())[method](`/api/admin${path}`);
    return id ? call.set('x-test-actor', String(id)) : call;
  };
  async function entry(shortid: string, journalId: string | null = 'j1', over: object = {}) {
    const now = new Date();
    return db.model(ENTRY_MODEL).create({
      shortid,
      uuid: shortid,
      ownerId: OWNER,
      journalId,
      workingRevisionId: new Types.ObjectId(),
      sentAt: now,
      createdAt: now,
      updatedAt: now,
      ...over,
    });
  }

  beforeAll(async () => {
    db = await openTestDb();
    const module = await Test.createTestingModule({
      imports: [
        MongooseModule.forRootAsync({
          useFactory: () => ({
            uri: `mongodb://${db.host}:${db.port}`,
            dbName: db.name,
            directConnection: true,
            autoIndex: false,
            autoCreate: false,
          }),
        }),
        Models,
        Seams,
        AdminModule,
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    app.use((req: ActorRequest, _res: Response, next: NextFunction) => {
      const id = req.header('x-test-actor');
      req.actor = id
        ? {
            accountId: id,
            isAdmin: id === String(ADMIN),
            curatorOf: curatorOf.get(id) ?? [],
            viaToken: req.header('x-test-token') === '1',
          }
        : null;
      next();
    });
    setupApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    await clearTestDb(db);
    jest.clearAllMocks();
    curatorOf.clear();
    curatorOf.set(String(CURATOR), ['j1']);
  });

  const reason = 'r';
  const ROUTES: [Method, string, object | undefined, jest.Mock | null][] = [
    ['post', '/entries/abc/lock', { locked: true, reason }, writer.lock],
    ['post', '/entries/abc/transfer', { accountId: ACCOUNT, reason }, writer.transfer],
    ['post', '/entries/abc/journal', { journalId: null, reason }, writer.setJournal],
    ['post', '/entries/abc/assign', { accountId: null }, writer.assign],
    ['post', '/entries/abc/purge', { confirm: 'abc', reason }, writer.purge],
    ['post', '/entries/assign', { ids: ['abc'], accountId: null }, writer.assign],
    ['get', '/overview', undefined, null],
    ['get', '/entries', undefined, null],
    ['get', '/accounts?q=a', undefined, accounts.search],
    ['get', `/accounts/${ACCOUNT}`, undefined, accounts.detail],
    ['patch', `/accounts/${ACCOUNT}`, { suspended: true, reason }, accounts.setSuspended],
    ['get', '/journals?active=true', undefined, journals.list],
    ['patch', '/journals/server:x', { active: true }, journals.update],
    ['post', '/journals', { name: 'J', issns: ['1234-567X'], kind: 'journal' }, journals.create],
    ['get', '/journals/j1/grants', undefined, grants.list],
    ['post', '/journals/j1/grants', { accountId: ACCOUNT }, grants.grant],
    ['delete', `/grants/${ACCOUNT}`, { reason }, grants.revoke],
    ['get', '/journal-requests', undefined, requests.list],
    ['patch', `/journal-requests/${ACCOUNT}`, { state: 'declined' }, requests.decide],
    ['get', '/claim-requests?state=open', undefined, claimRequests.list],
    ['patch', `/claim-requests/${ACCOUNT}`, { state: 'approved' }, claimRequests.decide],
    ['get', '/audit', undefined, null],
  ];

  it.each(ROUTES)('%s %s is for admins only', async (method, path, body, call) => {
    await entry('abc');
    const send = (who: Types.ObjectId | null) => as(who, method, path).send(body);
    await send(null).expect(401);
    await send(OWNER).expect(403);
    await send(CURATOR).expect(403);
    await send(ADMIN).set('x-test-token', '1').expect(403);
    if (call) expect(call).not.toHaveBeenCalled();
    expect((await send(ADMIN)).status).toBeLessThan(300);
    if (call) expect(call).toHaveBeenCalledTimes(1);
  });

  it('describes its routes', () => {
    const { paths } = buildOpenApi(app);
    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining([
        '/api/queue',
        '/api/reviewing/{id}',
        '/api/reviewing/{id}/versions/{n}/restore',
        '/api/admin/entries/assign',
        '/api/admin/entries/{id}/purge',
        '/api/admin/grants/{id}',
        '/api/admin/audit',
      ]),
    );
  });

  it('answers the same for an entry that does not exist', async () => {
    const body = { locked: true, reason };
    const missing = await as(CURATOR, 'post', '/entries/nothere/lock').send(body).expect(403);
    await entry('abc');
    const present = await as(CURATOR, 'post', '/entries/abc/lock').send(body).expect(403);
    expect(missing.body).toEqual(present.body);
  });

  it.each([
    ['post', '/entries/abc/purge', { confirm: 'ABC', reason }],
    ['post', '/entries/abc/purge', { confirm: '', reason }],
    ['post', '/entries/abc/purge', { confirm: 'abc', reason: ' ' }],
    ['post', '/entries/abc/purge', { confirm: ['abc'], reason }],
    ['post', '/entries/abc/lock', { locked: 'true', reason }],
    ['post', '/entries/abc/journal', { reason }],
    ['post', '/entries/abc/journal', { journalId: { $ne: 1 }, reason }],
    ['post', '/entries/abc/transfer', { accountId: 'x', reason }],
    ['post', '/entries/assign', { ids: [], accountId: null }],
    ['post', '/entries/assign', { ids: ['a b'], accountId: null }],
    [
      'post',
      '/entries/assign',
      { ids: Array.from({ length: 101 }, (_, i) => `e${i}`), accountId: null },
    ],
    ['patch', `/accounts/${ACCOUNT}`, { suspended: true, reason, role: 'admin' }],
    ['patch', '/journals/j1', {}],
    ['patch', '/journals/j1', { alertMailbox: 'a@example.org, b@example.org' }],
    ['patch', '/journals/j1', { alertMailbox: 'a@example.org\r\nBcc: b@example.org' }],
    ['post', '/journals', { name: 'J', issns: ['1234'], kind: 'journal' }],
    ['post', '/journals/j1/grants', { accountId: ACCOUNT, endsAt: '2000-01-01' }],
    ['post', '/journals/j1/grants', { accountId: ACCOUNT, endsAt: 'soon' }],
    ['delete', `/grants/${ACCOUNT}`, {}],
    ['get', '/audit?actor[$ne]=x', undefined],
    ['get', '/audit?actor=x', undefined],
    ['get', '/audit?from=yesterday', undefined],
    ['get', '/audit?to=2026-13-40', undefined],
    ['get', '/audit?from[$gt]=2026-01-01', undefined],
    ['get', '/accounts?role=owner', undefined],
    ['get', '/accounts?provider[$ne]=x', undefined],
    ['get', '/accounts?sort=email', undefined],
    ['get', '/accounts?suspended=perhaps', undefined],
    ['get', '/entries?owner=x', undefined],
    ['get', '/entries?flagged=perhaps', undefined],
    ['get', '/entries?state=withdrawn', undefined],
    ['get', '/entries?sort=owner', undefined],
    ['get', '/accounts?q=a&q=b', undefined],
    ['get', '/claim-requests?state=done', undefined],
    ['patch', `/claim-requests/${ACCOUNT}`, { state: 'open' }],
    ['patch', `/claim-requests/${ACCOUNT}`, { state: 'declined', reason: { $ne: 1 } }],
    ['patch', `/claim-requests/${ACCOUNT}`, { state: 'approved', accountId: ACCOUNT }],
  ] as [Method, string, object | undefined][])('refuses %s %s %j', async (method, path, body) => {
    await entry('abc');
    await as(ADMIN, method, path).send(body).expect(400);
    for (const call of [...Object.values(writer), journals.update, grants.grant, grants.revoke])
      expect(call).not.toHaveBeenCalled();
  });

  it('passes exact values on', async () => {
    await as(ADMIN, 'post', '/entries/abc/purge').send({ confirm: 'abc', reason }).expect(200);
    expect(writer.purge).toHaveBeenCalledWith(expect.anything(), 'abc', { confirm: 'abc', reason });
    await as(ADMIN, 'patch', '/journals/j1').send({ alertMailbox: null }).expect(200);
    expect(journals.update).toHaveBeenCalledWith(expect.anything(), 'j1', { alertMailbox: null });
    await as(ADMIN, 'post', '/journals/j1/grants')
      .send({ accountId: ACCOUNT, endsAt: '2999-01-01' })
      .expect(201);
    expect(grants.grant).toHaveBeenCalledWith(expect.anything(), 'j1', {
      accountId: ACCOUNT,
      endsAt: new Date('2999-01-01'),
    });
    await as(ADMIN, 'delete', `/grants/${ACCOUNT}`).send({ reason }).expect(204);
  });

  it('assigns only to someone who reviews for the journal', async () => {
    await entry('abc', 'j1');
    const send = (accountId: string | null) =>
      as(ADMIN, 'post', '/entries/abc/assign').send({ accountId });
    await send(ACCOUNT).expect(422);
    expect(writer.assign).not.toHaveBeenCalled();
    await send(String(CURATOR)).expect(200);
    await send(String(ADMIN)).expect(200);
    await send(null).expect(200);
    expect(writer.assign).toHaveBeenLastCalledWith(expect.anything(), 'abc', { accountId: null });
  });

  it('reports each entry of a bulk assignment', async () => {
    await entry('one', 'j1');
    await entry('two', 'j2');
    await entry('three', 'j1');
    await entry('four', 'j1');
    await entry('gone', 'j1', { purgedAt: new Date() });
    writer.assign.mockImplementation((_actor: unknown, id: string) => {
      if (id === 'three') return Promise.reject(new ConflictException('It changed.'));
      if (id === 'four') return Promise.reject(new Error('private detail'));
      return Promise.resolve({});
    });
    const { body } = await as(ADMIN, 'post', '/entries/assign')
      .send({ ids: ['one', 'two', 'three', 'four', 'gone', 'none'], accountId: String(CURATOR) })
      .expect(200);
    expect(body.results.map((r: { id: string; ok: boolean }) => [r.id, r.ok])).toEqual([
      ['one', true],
      ['two', false],
      ['three', false],
      ['four', false],
      ['gone', false],
      ['none', false],
    ]);
    expect(body.results[2].message).toBe('It changed.');
    expect(JSON.stringify(body)).not.toContain('private detail');
    writer.assign.mockReset().mockResolvedValue({});
  });

  it('lists audit events with the state of each chain', async () => {
    const row = await entry('abc');
    const stream = String(row._id);
    const event = (over: object) => ({
      stream,
      seq: 1,
      at: new Date(),
      actorId: OWNER,
      actorRole: 'owner',
      action: 'submit',
      changedFields: [],
      isPublic: false,
      hash: 'h',
      ...over,
    });
    await db.model(AUDIT_MODEL).create(event({}));
    await db.model(AUDIT_MODEL).create(event({ seq: 2, action: 'approve', actorId: ADMIN }));
    await db.model(AUDIT_MODEL).create(event({ stream: 'journal:j1', action: 'grant' }));
    audit.read.mockImplementation((s: string) =>
      Promise.resolve({ events: [], intact: s !== stream }),
    );
    const { body } = await as(ADMIN, 'get', '/audit').expect(200);
    expect(body.total).toBe(3);
    expect(body.items).toMatchObject([
      { stream: 'journal:j1', action: 'grant', intact: true },
      { stream, entry: 'abc', action: 'approve', intact: false },
      { stream, entry: 'abc', action: 'submit', intact: false },
    ]);
    expect(body.items[0].hash).toBeUndefined();
    expect(audit.read).toHaveBeenCalledTimes(2);
    const total = async (query: string) =>
      (await as(ADMIN, 'get', `/audit?${query}`).expect(200)).body.total as number;
    expect(await total('stream=abc')).toBe(2);
    expect(await total('stream=journal:j1')).toBe(1);
    expect(await total('action=approve')).toBe(1);
    expect(await total(`actor=${String(OWNER)}`)).toBe(2);
    expect(await total('stream=abc&skip=1&limit=1')).toBe(2);
    await db
      .model(AUDIT_MODEL)
      .create(event({ stream: 'old', at: new Date('2026-03-05T23:59:59.500Z') }));
    expect(await total('from=2026-03-05&to=2026-03-05')).toBe(1);
    expect(await total('to=2026-03-04')).toBe(0);
    expect(await total('from=2026-03-06')).toBe(3);
    expect(await total('from=2026-03-05T23:59:59Z&to=2026-03-06T00:00:00Z')).toBe(1);
  });

  describe('with entries in every state', () => {
    const day = (n: number) => new Date(Date.now() - n * 86_400_000);
    const mark = { by: ADMIN, at: day(1), reason: 'r' };
    const withCopy = async (shortid: string, state: string, over: object = {}) => {
      const row = await entry(shortid, 'j1', over);
      await db.model(REVISION_MODEL).create({
        _id: row.get('workingRevisionId') as Types.ObjectId,
        entryId: row._id,
        state,
        schemaVersion: '1.0.0',
        publication: { title: `Paper ${shortid}`, doi: '10.1000/x' },
        content: {},
        score: { version: 1, total: 0, max: 21 },
        createdBy: OWNER,
        createdAt: day(9),
        updatedAt: day(9),
        submittedAt: day(9),
      });
    };
    const released = { workingRevisionId: null, publishedRevisionId: new Types.ObjectId() };
    beforeEach(async () => {
      await withCopy('draft', 'draft', { sentAt: undefined });
      await withCopy('returned', 'changes_requested');
      await withCopy('waiting', 'submitted');
      await withCopy('declined', 'rejected', { ownerId: CURATOR });
      await entry('flagged', 'j2', { ...released, flag: { ...mark, kind: 'concern' } });
      await entry('asked', null, { ...released, withdrawalRequested: mark });
      await withCopy('gone', 'submitted', {
        publishedRevisionId: new Types.ObjectId(),
        withdrawn: mark,
      });
      await entry('purged', 'j1', { ...released, purgedAt: day(1) });
      await entry('discarded', 'j1', { workingRevisionId: null });
    });

    it('gives an overview that agrees with the list of entries and holds no address', async () => {
      const account = (over: object) =>
        db.model(ACCOUNT_MODEL).create({
          displayName: 'Somebody',
          email: 'private@example.org',
          identities: [],
          createdAt: day(100),
          ...over,
        });
      await account({ _id: CURATOR });
      await account({ createdAt: day(2) });
      const closed = await account({ suspended: true });
      curatorOf.set(String(closed._id), ['j1']);
      await account({ deletedAt: day(1) });
      const request = { name: 'A journal', requestedBy: OWNER, createdAt: day(1) };
      await db.model(JOURNAL_REQUEST_MODEL).create([request, { ...request, state: 'added' }]);
      const run = {
        accountId: OWNER,
        provider: 'p',
        model: 'm',
        ownKey: false,
        promptVersion: '1',
        consentVersion: '1',
      };
      await db.model(COPILOT_RUN_MODEL).create([
        { ...run, state: 'done', startedAt: new Date() },
        { ...run, state: 'failed', startedAt: day(3) },
        { ...run, state: 'failed', startedAt: day(40) },
      ]);
      await db
        .model(SPEND_DAY_MODEL)
        .create({ _id: new Date().toISOString().slice(0, 10), reservedUsd: 0.25 });
      const job = (key: string, state: string, over: object = {}) => ({
        key,
        to: 'account:private@example.org',
        template: 'message',
        state,
        nextAttemptAt: day(1),
        createdAt: day(1),
        ...over,
      });
      await db
        .model(MAIL_MODEL)
        .create([
          job('a', 'queued'),
          job('b', 'failed'),
          job('c', 'blocked'),
          job('d', 'sent', { sentAt: day(2) }),
          job('e', 'sent', { to: 'nobody', sentAt: day(1) }),
        ]);
      await db.model(AUDIT_MODEL).create({
        stream: 'journal:j1',
        seq: 1,
        at: new Date(),
        actorRole: 'admin',
        action: 'grant.given',
        isPublic: false,
        hash: 'h',
      });
      Object.assign(app.get(OverviewService), { kept: undefined });
      const { body, text } = await as(ADMIN, 'get', '/overview').expect(200);
      expect(body).toMatchObject({
        entries: { draft: 2, submitted: 1, rejected: 1, published: 2, removed: 1, flagged: 1 },
        oldestWaitingDays: 9,
        removalRequests: 1,
        openJournalRequests: 1,
        accounts: 3,
        newAccounts30d: 1,
        suspended: 1,
        admins: 1,
        curators: 1,
        activity: [{ stream: 'journal:j1', action: 'grant.given' }],
        copilot: { runsToday: 1, runs30d: 2, failed30d: 1, spentTodayUsd: 0.25, capUsd: 2 },
        mail: {
          waiting: 1,
          failed: 1,
          blocked: 1,
          lastSentAt: expect.stringContaining('T') as string,
          mode: 'allowlist',
        },
      });
      expect(text).not.toContain('@');
      const { counts } = (await as(ADMIN, 'get', '/entries').expect(200)).body;
      expect(counts).toMatchObject(body.entries);
      await db.model(ENTRY_MODEL).deleteMany({});
      expect((await as(ADMIN, 'get', '/overview')).body).toEqual(body);
    });

    it('gives zeros when there is nothing', async () => {
      await clearTestDb(db);
      curatorOf.clear();
      Object.assign(app.get(OverviewService), { kept: undefined });
      const { body } = await as(ADMIN, 'get', '/overview').expect(200);
      expect(body).toMatchObject({
        entries: { draft: 0, submitted: 0 },
        oldestWaitingDays: null,
        curators: 0,
        activity: [],
        mail: { lastSentAt: null },
      });
    });

    it('lists every entry, with filters', async () => {
      const ids = async (query: string) =>
        (await as(ADMIN, 'get', `/entries?${query}`).expect(200)).body.items
          .map((i: { id: string }) => i.id)
          .sort();
      expect(await ids('')).toEqual(
        ['draft', 'returned', 'waiting', 'declined', 'flagged', 'asked', 'gone'].sort(),
      );
      expect(await ids('state=draft')).toEqual(['draft', 'returned']);
      expect(await ids('state=removed')).toEqual(['gone']);
      expect(await ids('state=removal_requested')).toEqual(['asked']);
      expect(await ids('flagged=true')).toEqual(['flagged']);
      expect(await ids('flagged=true&state=draft')).toEqual([]);
      expect(await ids('flagged=false')).not.toContain('flagged');
      expect(await ids('journal=j2')).toEqual(['flagged']);
      expect(await ids('journal=none')).toEqual(['asked']);
      expect(await ids(`owner=${String(CURATOR)}`)).toEqual(['declined']);
      expect(await ids('q=paper%20wait')).toEqual(['waiting']);
      const page = (await as(ADMIN, 'get', '/entries?skip=1&limit=2&sort=title')).body;
      expect(page).toMatchObject({ total: 7, skip: 1, limit: 2 });
      const waiting = (await as(ADMIN, 'get', '/entries?state=submitted')).body.items[0];
      expect(waiting).toMatchObject({
        status: 'submitted',
        waitingDays: 9,
        authorship: 'human',
        doiUrl: 'https://doi.org/10.1000/x',
      });
      const [flagged] = (await as(ADMIN, 'get', '/entries?flagged=true')).body.items;
      expect(flagged.flag).toMatchObject({ kind: 'concern' });
    });
  });

  it('puts the parts of one account together', async () => {
    const account = { id: ACCOUNT, name: 'Somebody' };
    accounts.detail.mockResolvedValueOnce({ account, logins: [{ provider: 'orcid' }] });
    grants.listFor.mockResolvedValueOnce([{ id: 'g' }]);
    owned.ownedBy.mockResolvedValueOnce({ items: [{ id: 'abc' }] });
    const mine = { actorId: new Types.ObjectId(ACCOUNT) };
    const event = {
      stream: 'x',
      at: new Date(),
      actorRole: 'owner',
      action: 'saved',
      isPublic: false,
      hash: 'h',
    };
    await db.model(AUDIT_MODEL).create([
      { ...event, seq: 1, ...mine },
      { ...event, seq: 2, actorId: OWNER },
    ]);
    const { body } = await as(ADMIN, 'get', `/accounts/${ACCOUNT}`).expect(200);
    expect(body).toMatchObject({
      account,
      logins: [{ provider: 'orcid' }],
      grants: [{ id: 'g' }],
      entries: [{ id: 'abc' }],
      activity: [{ seq: 1, action: 'saved' }],
    });
    expect(body.activity).toHaveLength(1);
    expect(owned.ownedBy).toHaveBeenCalledWith(mine.actorId, { skip: 0, limit: 50 });
    await as(ADMIN, 'get', '/accounts/nobody').expect(404);
  });
});
