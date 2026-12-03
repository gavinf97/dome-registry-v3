import { Global, Logger, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { NextFunction, Response } from 'express';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { APP_CONFIG } from '../config/configuration';
import { MODELS } from '../database/database.module';
import * as m from '../models';
import type { Actor } from '../permissions/permissions';
import {
  ActorRequest,
  Alerts,
  AuditInput,
  AuditLog,
  IdentifierResolver,
  JournalDirectory,
  People,
} from '../seams';
import type { Resolved } from '../seams';
import { DuplicatesService } from '../resolve/duplicates.service';
import { LookupLimit } from '../resolve/lookup-limit';
import { ResolveController } from '../resolve/resolve.controller';
import { setupApp } from '../setup';
import { clearTestDb, openTestDb, TEST_DB, TEST_URI } from '../testing/db';
import { GRANT_REVOKED, REVOCATION_STREAM } from './grant-reader.service';
import { GrantsService } from './grants.service';
import { JournalAdminService } from './journal-admin.service';
import { journalKey } from './journal-key';
import type { JournalList, ListRow } from './journal-list';
import { loadJournals } from './journal-loader';
import { JournalRequestService } from './journal-request.service';
import { JournalsModule } from './journals.module';
import { JournalsService } from './journals.service';

const events: (AuditInput & { at: Date })[] = [];
const state = { intact: true };
const audit: Pick<AuditLog, 'append' | 'read'> = {
  append: (input) => {
    events.push({ ...input, at: new Date() });
    return Promise.resolve();
  },
  read: (stream) =>
    Promise.resolve({
      events: events.filter((e) => e.stream === stream) as unknown as m.AuditEvent[],
      intact: state.intact,
    }),
};
const alerts = {
  toAccount: jest.fn(),
  toReviewers: jest.fn(),
  toAdmins: jest.fn(),
  confirmation: jest.fn(),
};
const people = {
  publicNames: (ids: (Types.ObjectId | null | undefined)[]) =>
    Promise.resolve(new Map(ids.map((id) => [String(id), { id: String(id), name: 'A Person' }]))),
  verifiedOrcid: () => Promise.resolve(null),
};
const resolver = { resolve: jest.fn(), fullText: jest.fn(), normalise: jest.fn() };

@Global()
@Module({
  providers: [
    { provide: AuditLog, useValue: audit },
    { provide: Alerts, useValue: alerts },
    { provide: People, useValue: people },
    { provide: IdentifierResolver, useValue: resolver },
    {
      provide: APP_CONFIG,
      useValue: { signingKey: 's'.repeat(64), mongo: { maxTimeMs: 5000 } },
    },
  ],
  exports: [AuditLog, Alerts, People, IdentifierResolver, APP_CONFIG],
})
class SeamsModule {}

@Global()
@Module({
  imports: [
    MongooseModule.forRoot(TEST_URI, {
      dbName: TEST_DB,
      directConnection: true,
      autoIndex: false,
      autoCreate: false,
    }),
    MongooseModule.forFeature(MODELS),
  ],
  exports: [MongooseModule],
})
class TestDbModule {}

const admin: Actor = { accountId: String(new Types.ObjectId()), isAdmin: true, curatorOf: [] };
const person = (over: Partial<Actor> = {}): Actor => ({
  accountId: String(new Types.ObjectId()),
  isAdmin: false,
  curatorOf: [],
  ...over,
});

const listRow = (_id: string, name: string, over: Partial<ListRow> = {}): ListRow => {
  const base = { issns: [], aliases: [], kind: 'journal' as const, ...over };
  return {
    _id,
    name,
    ...base,
    keys: [...new Set([name, over.abbreviation ?? '', ...base.aliases].map(journalKey))]
      .filter(Boolean)
      .sort(),
    inObservatory: true,
    nlmIds: [],
  };
};
const list = (version: string, rows: ListRow[]): JournalList => ({ version, rows });
const ROWS = [
  listRow('101285081', 'PloS one', { abbreviation: 'PLoS One', issns: ['1932-6203'] }),
  listRow('101215604', 'Nature methods', { issns: ['1548-7091'] }),
  listRow('server:biorxiv', 'bioRxiv', { kind: 'preprint' }),
];
const PLOS = '101285081';

describe('journals on MongoDB 4.2', () => {
  let db: Connection;
  let app: NestExpressApplication;
  let current: Actor | null = null;
  let directory: JournalDirectory;
  let grants: GrantsService;
  let journalAdmin: JournalAdminService;
  let requests: JournalRequestService;
  let journals: JournalsService;

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = await openTestDb();
    const ref = await Test.createTestingModule({
      imports: [TestDbModule, SeamsModule, JournalsModule],
      controllers: [ResolveController],
      providers: [DuplicatesService, LookupLimit],
    }).compile();
    app = ref.createNestApplication<NestExpressApplication>();
    app.use((req: ActorRequest, _: Response, next: NextFunction) => {
      req.actor = current;
      next();
    });
    setupApp(app);
    await app.init();
    directory = app.get(JournalDirectory);
    grants = app.get(GrantsService);
    journalAdmin = app.get(JournalAdminService);
    requests = app.get(JournalRequestService);
    journals = app.get(JournalsService);
  });

  beforeEach(async () => {
    await clearTestDb(db);
    events.length = 0;
    state.intact = true;
    current = null;
    alerts.toAccount.mockReset();
    alerts.toAdmins.mockReset();
    resolver.resolve.mockReset();
    journals.invalidate();
    (journals as unknown as { counts?: unknown }).counts = undefined;
    for (const id of [PLOS, '101215604'])
      (
        journals as unknown as { grants: { forget(id: string): void; reported: Set<string> } }
      ).grants.forget(id);
    await load(list('v1', ROWS));
  });

  afterAll(async () => {
    await clearTestDb(db);
    await app.close();
    await db.close();
  });

  const load = (l: JournalList, confirm = true) =>
    loadJournals(db.model<m.Journal>(m.JOURNAL_MODEL), l, { confirm, maxTimeMs: 5000 });
  const raw = (model: string) => db.model(model).collection;

  async function account(over: Partial<m.Account> = {}): Promise<Types.ObjectId> {
    const _id = new Types.ObjectId();
    await db.model(m.ACCOUNT_MODEL).create({
      _id,
      identities: [
        {
          issuer: 'https://example.org',
          subject: String(_id),
          provider: 'keycloak',
          linkedAt: new Date(),
          signature: '0'.repeat(64),
        },
      ],
      displayName: 'A Person',
      showName: true,
      createdAt: new Date(),
      ...over,
    });
    return _id;
  }

  async function entry(over: Partial<m.Entry>, title?: string): Promise<m.Entry> {
    const _id = new Types.ObjectId();
    const revisionId = new Types.ObjectId();
    if (title)
      await db.model(m.REVISION_MODEL).create({
        _id: revisionId,
        entryId: _id,
        state: 'published',
        schemaVersion: '1.0.0',
        publication: { title },
        content: {},
        score: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    const row = {
      _id,
      shortid: String(_id).slice(-10),
      uuid: String(_id),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...(title && over.workingRevisionId !== undefined
        ? { workingRevisionId: revisionId }
        : title
          ? { publishedRevisionId: revisionId }
          : {}),
    };
    await db.model(m.ENTRY_MODEL).create({ ...over, ...row });
    return { ...over, ...row } as unknown as m.Entry;
  }

  describe('the loader', () => {
    it('writes nothing in a dry run', async () => {
      await clearTestDb(db);
      expect(await load(list('v1', ROWS), false)).toMatchObject({
        inList: 3,
        added: 3,
        changed: 0,
      });
      expect(await raw(m.JOURNAL_MODEL).countDocuments()).toBe(0);
    });

    it('changes nothing the second time', async () => {
      const before = await raw(m.JOURNAL_MODEL).find().toArray();
      expect(await load(list('v1', ROWS))).toMatchObject({ added: 0, changed: 0, same: 3 });
      expect(await raw(m.JOURNAL_MODEL).find().toArray()).toEqual(before);
    });

    it('keeps active, the mailbox, admin journals and journals no longer listed', async () => {
      await journalAdmin.update(admin, PLOS, {
        active: true,
        alertMailbox: 'office@example.org',
      });
      const local = await journalAdmin.create(admin, {
        name: 'A local journal',
        issns: [],
        kind: 'other',
      });
      const next = list('v2', [
        listRow(PLOS, 'PLOS ONE', { issns: ['1932-6203'] }),
        listRow('server:biorxiv', 'bioRxiv', { kind: 'preprint' }),
      ]);
      expect(await load(next)).toMatchObject({ added: 0, changed: 2, kept: 1, adminRows: 1 });
      expect(await raw(m.JOURNAL_MODEL).findOne({ _id: PLOS as never })).toEqual({
        _id: PLOS,
        name: 'PLOS ONE',
        issns: ['1932-6203'],
        aliases: [],
        keys: ['plosone'],
        kind: 'journal',
        active: true,
        alertMailbox: 'office@example.org',
        listVersion: 'v2',
      });
      expect(await directory.get(local.id)).toMatchObject({ name: 'A local journal' });
      expect(await directory.get('101215604')).not.toBeNull();
    });
  });

  describe('everyone who can review', () => {
    it('counts only grants that count', async () => {
      for (const id of [PLOS, '101215604']) await journalAdmin.setActive(admin, id, true);
      const [curator, ended, forged, back] = [
        await account(),
        await account(),
        await account(),
        await account(),
      ];
      await grants.grant(admin, PLOS, { accountId: String(curator) });
      await grants.grant(admin, '101215604', { accountId: String(curator) });
      const old = await grants.grant(admin, PLOS, { accountId: String(ended) });
      await grants.revoke(admin, old.id, 'Left');
      const given = await grants.grant(admin, PLOS, { accountId: String(back) });
      const copy = await raw(m.JOURNAL_GRANT_MODEL).findOne({ _id: new Types.ObjectId(given.id) });
      await grants.revoke(admin, given.id, 'Left');
      // The row as it was before it was revoked, put back by hand.
      await raw(m.JOURNAL_GRANT_MODEL).replaceOne({ _id: copy!._id }, copy!);
      await raw(m.JOURNAL_GRANT_MODEL).insertOne({
        accountId: forged,
        journalId: PLOS,
        grantedBy: new Types.ObjectId(admin.accountId),
        grantedAt: new Date(),
        signature: '0'.repeat(64),
      });
      expect(await directory.curators()).toEqual(
        new Map([[String(curator), [PLOS, '101215604'].sort()]]),
      );
      const mine = await grants.listFor(admin, String(curator));
      expect(mine.map((g) => [g.journal.name, g.state]).sort()).toEqual([
        ['Nature methods', 'live'],
        ['PloS one', 'live'],
      ]);
      expect((await grants.listFor(admin, String(forged)))[0]).toMatchObject({
        state: 'invalid',
        valid: false,
      });
      expect((await grants.listFor(admin, String(back)))[0]).toMatchObject({ valid: false });
      await expect(grants.listFor(person(), String(curator))).rejects.toThrow('admin');
      await journalAdmin.setActive(admin, PLOS, false);
      expect(await directory.curators()).toEqual(new Map([[String(curator), ['101215604']]]));
      state.intact = false;
      (journals as unknown as { grants: { forget(id: string): void } }).grants.forget('101215604');
      expect(await directory.curators()).toEqual(new Map());
    });
  });

  describe('public routes', () => {
    it('searches without signing in and hides the mailbox', async () => {
      await raw(m.JOURNAL_MODEL).updateOne(
        { _id: PLOS as never },
        { $set: { alertMailbox: 'office@example.org' } },
      );
      await entry({ journalId: PLOS }, 'Published');
      await entry(
        { journalId: PLOS, withdrawn: { by: new Types.ObjectId(), at: new Date(), reason: 'x' } },
        'Gone',
      );
      await entry({ journalId: PLOS, purgedAt: new Date() }, 'Purged');
      await entry({ journalId: PLOS });
      const res = await request(app.getHttpServer()).get('/api/journals?q=plos&limit=5');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        {
          id: PLOS,
          name: 'PloS one',
          abbreviation: 'PLoS One',
          issns: ['1932-6203'],
          kind: 'journal',
          active: false,
          entries: 1,
          usesRegistry: false,
          observatoryName: 'PloS one',
        },
      ]);
    });

    it('lists journals in use when there is no search text', async () => {
      await journalAdmin.setActive(admin, '101215604', true);
      const res = await request(app.getHttpServer()).get('/api/journals');
      expect((res.body as { id: string }[]).map((j) => j.id)).toEqual(['101215604']);
    });

    it('puts journals that use the Registry first, and pages', async () => {
      await load(
        list('v3', [
          ...ROWS,
          listRow('101596872', 'GigaScience', { issns: ['2047-217X'] }),
          listRow('101775049', 'GigaByte (Hong Kong, China)'),
          listRow('9000001', 'Giga studies'),
        ]),
      );
      await journalAdmin.setActive(admin, '101215604', true);
      journals.invalidate();
      const get = async (query: string) =>
        (await request(app.getHttpServer()).get(`/api/journals${query}`)).body as {
          id: string;
          usesRegistry: boolean;
          observatoryName?: string;
        }[];
      const all = await get('');
      expect(all.map((j) => [j.id, j.usesRegistry])).toEqual([
        ['101775049', true],
        ['101596872', true],
        ['101215604', false],
      ]);
      expect((await get('?skip=1&limit=1')).map((j) => j.id)).toEqual(['101596872']);
      expect(await get('?skip=9')).toEqual([]);
      const found = await get('?q=giga');
      expect(found[2]).toMatchObject({ id: '9000001' });
      expect(found[2]).not.toHaveProperty('observatoryName');
      expect((await get('?q=giga&skip=2')).map((j) => j.id)).toEqual(['9000001']);
      expect(
        (await request(app.getHttpServer()).get('/api/journals/101596872')).body,
      ).toMatchObject({ usesRegistry: true, observatoryName: 'GigaScience' });
    });

    it.each([
      '/api/journals?limit=0',
      '/api/journals?skip=-1',
      '/api/journals?limit=101',
      '/api/journals?q[$ne]=x',
      `/api/journals?q=${'x'.repeat(201)}`,
      '/api/journals?other=1',
    ])('refuses %s', async (path) => {
      expect((await request(app.getHttpServer()).get(path)).status).toBe(400);
    });

    it.each(['nothing', '%7B%24ne%3A1%7D', 'a%2Fb', 'x'.repeat(100)])(
      'gives 404 for the journal %s',
      async (id) => {
        expect((await request(app.getHttpServer()).get(`/api/journals/${id}`)).status).toBe(404);
      },
    );

    it('names only curators who show their name', async () => {
      const shown = await account();
      const hidden = await account({ showName: false });
      const suspended = await account();
      await journalAdmin.setActive(admin, PLOS, true);
      for (const id of [shown, hidden, suspended])
        await grants.grant(admin, PLOS, { accountId: String(id) });
      await raw(m.ACCOUNT_MODEL).updateOne({ _id: suspended }, { $set: { suspended: true } });
      const res = await request(app.getHttpServer()).get(`/api/journals/${PLOS}`);
      expect(res.body).toMatchObject({
        id: PLOS,
        active: true,
        curators: [{ id: String(shown), name: 'A Person' }],
      });
      expect((res.body as { curators: unknown[] }).curators).toHaveLength(1);
    });
  });

  describe('grants', () => {
    let curator: Types.ObjectId;
    beforeEach(async () => {
      curator = await account();
      await journalAdmin.setActive(admin, PLOS, true);
    });
    const give = (endsAt?: Date) =>
      grants.grant(admin, PLOS, { accountId: String(curator), endsAt });
    const rights = () => directory.grantsFor(curator);

    it('gives rights at once, records it and tells the person', async () => {
      expect(await rights()).toEqual([]);
      const view = await give();
      expect(view).toMatchObject({ state: 'live', valid: true, account: { id: String(curator) } });
      expect(await rights()).toEqual([PLOS]);
      expect((await directory.curatorsOf(PLOS)).map(String)).toEqual([String(curator)]);
      expect(events.at(-1)).toMatchObject({ stream: `journal:${PLOS}`, action: 'grant.given' });
      expect(alerts.toAccount).toHaveBeenCalledWith(
        curator,
        'grant-given',
        { journal: 'PloS one' },
        `grant-given:${view.id}`,
      );
    });

    it('stops at once when the grant is revoked', async () => {
      const { id } = await give();
      expect(await rights()).toEqual([PLOS]);
      await grants.revoke(admin, id, 'Left the journal');
      expect(await rights()).toEqual([]);
      expect(await directory.curatorsOf(PLOS)).toEqual([]);
      expect(
        events.filter((e) => e.action === GRANT_REVOKED).map((e) => [e.stream, e.reason]),
      ).toEqual([
        [REVOCATION_STREAM, 'Left the journal'],
        [`journal:${PLOS}`, 'Left the journal'],
      ]);
      expect((await grants.list(admin, PLOS))[0]).toMatchObject({ state: 'revoked', valid: false });
      await expect(grants.revoke(admin, id, 'again')).rejects.toThrow('already removed');
    });

    it('stays revoked when revokedAt is cleared in the database', async () => {
      const { id } = await give();
      await grants.revoke(admin, id, 'x');
      const rows = raw(m.JOURNAL_GRANT_MODEL);
      await rows.updateOne({}, { $unset: { revokedAt: 1 } });
      expect(await rights()).toEqual([]);
      await rows.updateOne({}, { $unset: { revokedBy: 1 } });
      expect(await rights()).toEqual([]);
      await rows.updateOne({}, { $set: { revokedAt: null, revokedBy: null } });
      expect(await rights()).toEqual([]);
    });

    it('stays revoked when a copy of the live row is put back', async () => {
      const { id } = await give();
      const rows = raw(m.JOURNAL_GRANT_MODEL);
      const copy = (await rows.findOne({}))!;
      await grants.revoke(admin, id, 'x');
      await rows.deleteMany({});
      await rows.insertOne(copy);
      expect(await rights()).toEqual([]);
      expect(await directory.curatorsOf(PLOS)).toEqual([]);
      expect((await grants.list(admin, PLOS))[0]).toMatchObject({ state: 'invalid', valid: false });
    });

    it('stays revoked when the journal of the row was changed before and after', async () => {
      const { id } = await give();
      const rows = raw(m.JOURNAL_GRANT_MODEL);
      const copy = (await rows.findOne({}))!;
      await rows.updateOne({}, { $set: { journalId: '101215604' } });
      await grants.revoke(admin, id, 'x');
      await rows.deleteMany({});
      await rows.insertOne(copy);
      expect(await rights()).toEqual([]);
    });

    it('counts as revoked when the service stopped before the row changed', async () => {
      const { id } = await give();
      for (const stream of [REVOCATION_STREAM])
        events.push({
          stream,
          actor: admin,
          actorRole: 'admin',
          action: GRANT_REVOKED,
          detail: { grantId: id },
          isPublic: false,
          at: new Date(),
        });
      expect(await rights()).toEqual([]);
    });

    it('gives nothing while a trail does not verify', async () => {
      await give();
      state.intact = false;
      expect(await rights()).toEqual([]);
    });

    it('ends by itself at the end date', async () => {
      await give(new Date(Date.now() + 60));
      expect(await rights()).toEqual([PLOS]);
      await new Promise((done) => setTimeout(done, 80));
      expect(await rights()).toEqual([]);
      expect((await grants.list(admin, PLOS))[0]).toMatchObject({ state: 'ended' });
    });

    it.each([
      ['another journal', { journalId: '101215604' }],
      ['a later end', { endsAt: new Date(Date.now() + 1e9) }],
      ['another signature', { signature: 'a'.repeat(64) }],
      ['an object as signature', { signature: { x: 1 } }],
    ])('ignores a row changed to %s, and says so without values', async (_, change) => {
      const warn = jest.spyOn(Logger.prototype, 'warn');
      warn.mockClear();
      await journalAdmin.setActive(admin, '101215604', true);
      await give();
      await raw(m.JOURNAL_GRANT_MODEL).updateOne({}, { $set: change });
      expect(await rights()).toEqual([]);
      await rights();
      expect(warn.mock.calls).toEqual([['A journal grant with a bad signature was ignored.']]);
    });

    it('ignores a row written straight into the database', async () => {
      await raw(m.JOURNAL_GRANT_MODEL).insertOne({
        accountId: curator,
        journalId: PLOS,
        grantedBy: new Types.ObjectId(admin.accountId),
        grantedAt: new Date(),
        signature: 'f'.repeat(64),
      });
      expect(await rights()).toEqual([]);
      const [bad] = await grants.list(admin, PLOS);
      expect(bad).toMatchObject({ state: 'invalid', valid: false });
      expect(await grants.revoke(admin, bad!.id, 'Not ours')).toMatchObject({ state: 'invalid' });
      expect(alerts.toAccount).not.toHaveBeenCalled();
    });

    it('gives a grant to one account only', async () => {
      await give();
      const other = await account();
      await raw(m.JOURNAL_GRANT_MODEL).updateOne({}, { $set: { accountId: other } });
      expect(await directory.grantsFor(other)).toEqual([]);
    });

    it('gives no rights in a journal that is closed', async () => {
      await give();
      await journalAdmin.setActive(admin, PLOS, false);
      expect(await rights()).toEqual([]);
      expect(await directory.curatorsOf(PLOS)).toEqual([]);
      await journalAdmin.setActive(admin, PLOS, true);
      expect(await rights()).toEqual([PLOS]);
    });

    it('refuses a second live grant, a past end date and an unknown account or journal', async () => {
      await give();
      await expect(give()).rejects.toThrow('already review');
      await expect(
        grants.grant(admin, PLOS, {
          accountId: String(await account()),
          endsAt: new Date(Date.now() - 1),
        }),
      ).rejects.toThrow('in the future');
      for (const id of ['nope', String(new Types.ObjectId())])
        await expect(grants.grant(admin, PLOS, { accountId: id })).rejects.toThrow(
          'no such account',
        );
      const suspended = await account({ suspended: true });
      await expect(grants.grant(admin, PLOS, { accountId: String(suspended) })).rejects.toThrow(
        'suspended',
      );
      await expect(grants.grant(admin, 'nope', { accountId: String(curator) })).rejects.toThrow(
        'no such journal',
      );
      await expect(grants.revoke(admin, 'nope', 'x')).rejects.toThrow('no such grant');
    });

    it.each([
      ['a registered user', person()],
      ['a curator of the journal', person({ curatorOf: [PLOS] })],
      ['an admin using a token', { ...admin, viaToken: true }],
      ['a suspended admin', { ...admin, suspended: true }],
    ])('refuses %s', async (_, actor) => {
      const { id } = await give();
      for (const attempt of [
        () => grants.list(actor, PLOS),
        () => grants.grant(actor, PLOS, { accountId: String(curator) }),
        () => grants.revoke(actor, id, 'x'),
        () => journalAdmin.list(actor, { skip: 0, limit: 10 }),
        () => journalAdmin.create(actor, { name: 'X', issns: [], kind: 'other' }),
        () => journalAdmin.update(actor, PLOS, { active: false }),
        () => journalAdmin.setActive(actor, PLOS, false),
        () => journalAdmin.setMailbox(actor, PLOS, null),
        () => requests.list(actor, { skip: 0, limit: 10 }),
        () => requests.decide(actor, id, { state: 'declined' }),
      ])
        await expect(attempt()).rejects.toThrow('Only an admin');
      expect(await rights()).toEqual([PLOS]);
    });
  });

  describe('journal administration', () => {
    it('opens a journal, sets its mailbox and records both without the address', async () => {
      const view = await journalAdmin.update(admin, PLOS, {
        active: true,
        alertMailbox: ' office@example.org ',
      });
      expect(view).toMatchObject({ active: true, alertMailbox: 'office@example.org' });
      expect(await directory.alertMailbox(PLOS)).toBe('office@example.org');
      expect(events.map((e) => e.action)).toEqual(['journal.mailbox-set', 'journal.opened']);
      expect(JSON.stringify(events)).not.toContain('office@example.org');
      await journalAdmin.setActive(admin, PLOS, true);
      expect(events).toHaveLength(2);
      await journalAdmin.setMailbox(admin, PLOS, null);
      expect(await directory.alertMailbox(PLOS)).toBeNull();
    });

    it('gives no mailbox for a closed journal', async () => {
      await journalAdmin.setMailbox(admin, PLOS, 'office@example.org');
      expect(await directory.alertMailbox(PLOS)).toBeNull();
    });

    it('lists with the mailbox and the active filter', async () => {
      await journalAdmin.update(admin, PLOS, { active: true, alertMailbox: 'office@example.org' });
      expect(await journalAdmin.list(admin, { active: true, skip: 0, limit: 10 })).toMatchObject([
        { id: PLOS, alertMailbox: 'office@example.org' },
      ]);
      expect(
        await journalAdmin.list(admin, { q: 'plos', active: false, skip: 0, limit: 10 }),
      ).toEqual([]);
    });

    it('adds a journal once', async () => {
      const input = { name: ' Example  Letters ', issns: ['0065258x'], kind: 'journal' as const };
      expect(await journalAdmin.addLocal(admin, input)).toMatchObject({
        id: 'local:example-letters',
        name: 'Example Letters',
        issns: ['0065-258X'],
        active: false,
      });
      await expect(journalAdmin.create(admin, input)).rejects.toThrow('already uses');
      expect(await journals.match({ names: ['Example Letters'] })).toBe('local:example-letters');
    });

    it.each([
      [{ name: 'PLOS ONE', issns: [] }, 'already uses'],
      [{ name: 'New', issns: ['1932-6203'] }, 'already uses'],
      [{ name: 'New', issns: ['1932-6204'] }, 'not valid'],
      [{ name: '&', issns: [] }, 'letters or digits'],
    ])('refuses to add %p', async (input, message) => {
      await expect(journalAdmin.create(admin, { ...input, kind: 'other' })).rejects.toThrow(
        message,
      );
    });

    it.each(['nope', 'a@example.org,b@example.org'])('refuses the mailbox %s', async (box) => {
      await expect(journalAdmin.setMailbox(admin, PLOS, box)).rejects.toThrow('one email address');
    });

    it('gives 404 for a journal that is not there', async () => {
      await expect(journalAdmin.setActive(admin, 'nope', true)).rejects.toThrow('no such journal');
    });
  });

  describe('journal requests', () => {
    const post = (body: object) =>
      request(app.getHttpServer()).post('/api/journal-requests').send(body);

    it('needs a person who is signed in', async () => {
      expect((await post({ name: 'X' })).status).toBe(401);
      current = person({ viaToken: true });
      expect((await post({ name: 'X' })).status).toBe(403);
      current = person({ suspended: true });
      expect((await post({ name: 'X' })).status).toBe(403);
    });

    it('keeps a request for an admin, who answers it once', async () => {
      current = person();
      const own = await entry({ ownerId: new Types.ObjectId(current.accountId) });
      const res = await post({
        name: 'New  journal',
        issn: '19326203',
        url: 'https://example.org/j',
        entryId: own.shortid,
      });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: expect.any(String) as string, state: 'open' });
      expect(alerts.toAdmins.mock.calls).toEqual([
        [
          'journal-requested',
          { journal: 'New journal' },
          `journal-requested:${(res.body as { id: string }).id}`,
        ],
      ]);
      const [row] = await requests.list(admin, { state: 'open', skip: 0, limit: 10 });
      expect(row).toMatchObject({
        name: 'New journal',
        issn: '1932-6203',
        url: 'https://example.org/j',
        entryId: own.shortid,
        requestedBy: { id: current.accountId },
      });
      await expect(requests.decide(admin, row!.id, { state: 'added' })).rejects.toThrow('name the');
      expect(
        await requests.decide(admin, row!.id, { state: 'added', journalId: PLOS }),
      ).toMatchObject({ state: 'added', journalId: PLOS });
      await expect(requests.decide(admin, row!.id, { state: 'declined' })).rejects.toThrow(
        'already been answered',
      );
      expect(await requests.decide(admin, row!.id, { state: 'open' })).toMatchObject({
        state: 'open',
      });
    });

    it.each([
      [{}, 400],
      [{ name: ' ' }, 400],
      [{ name: 'X', state: 'added' }, 400],
      [{ name: 'X', requestedBy: 'y' }, 400],
      [{ name: 'X', issn: '1932-6204' }, 400],
      [{ name: 'X', url: 'javascript:alert(1)' }, 400],
      [{ name: 'X', url: 'https://user:pass@example.org/' }, 400],
      [{ name: { $ne: 1 } }, 400],
      [{ name: 'x'.repeat(301) }, 400],
      [{ name: 'X', entryId: 'nope' }, 404],
    ])('refuses %p', async (body, status) => {
      current = person();
      expect((await post(body)).status).toBe(status);
      expect(await raw(m.JOURNAL_REQUEST_MODEL).countDocuments()).toBe(0);
    });

    it("says nothing about another person's entry", async () => {
      const other = await entry({ ownerId: new Types.ObjectId() }, 'Published');
      current = person();
      expect((await post({ name: 'X', entryId: other.shortid })).status).toBe(404);
    });

    it('limits open requests for each person', async () => {
      current = person();
      for (let i = 0; i < 20; i++) expect((await post({ name: `J ${i}` })).status).toBe(201);
      expect((await post({ name: 'One more' })).status).toBe(429);
    });
  });

  describe('POST /resolve', () => {
    const post = (identifier: unknown) =>
      request(app.getHttpServer()).post('/api/resolve').send({ identifier });
    const found: Resolved = {
      publication: {
        title: 'T',
        authors: 'Example A',
        journal: 'PloS one',
        year: '2017',
        doi: '10.1234/x',
        pmid: '1',
        pmcid: 'PMC1',
        tags: [],
      },
      journalId: PLOS,
      journalStatus: 'resolved',
      openAccess: true,
      licence: 'cc by',
      fullText: true,
      normalised: { doi: '10.1234/x', pmid: '1', pmcid: 'PMC1' },
    };

    it('needs a person who is signed in', async () => {
      expect((await post('10.1234/x')).status).toBe(401);
      current = person({ suspended: true });
      expect((await post('10.1234/x')).status).toBe(403);
      expect(resolver.resolve).not.toHaveBeenCalled();
    });

    it('answers with the paper, its journal and the entries the caller may know of', async () => {
      current = person();
      const me = new Types.ObjectId(current.accountId);
      const other = new Types.ObjectId();
      const doi = { normalised: { doi: '10.1234/x' } };
      const working = { workingRevisionId: new Types.ObjectId() };
      const published = await entry({ ...doi, ownerId: other }, 'Published by another');
      const mine = await entry({ ...doi, ownerId: me, ...working }, 'My draft');
      const byPmcid = await entry({ normalised: { pmcid: 'PMC1' } }, 'Same PMCID');
      await entry({ ...doi, ownerId: other, ...working }, 'Secret draft');
      await entry({ ...doi, ownerId: me });
      await entry({ ...doi, purgedAt: new Date() }, 'Purged');
      await entry({ ...doi, withdrawn: { by: me, at: new Date(), reason: 'x' } }, 'Withdrawn');
      await entry({ normalised: { doi: '10.1234/y' } }, 'Another paper');
      resolver.resolve.mockResolvedValue(found);
      const res = await post('10.1234/X');
      expect(res.status).toBe(200);
      const { publication, openAccess, licence, fullText, journalStatus } = found;
      expect(res.body).toEqual({
        publication,
        openAccess,
        licence,
        fullText,
        journalStatus,
        journalRef: { id: PLOS, name: 'PloS one' },
        duplicates: [
          { id: published.shortid, title: 'Published by another', relation: 'other' },
          { id: mine.shortid, title: 'My draft', relation: 'own' },
          { id: byPmcid.shortid, title: 'Same PMCID', relation: 'other' },
        ],
      });
    });

    it.each([
      ['not a paper', 400],
      ['', 400],
      [{ $ne: 1 }, 400],
      ['x'.repeat(2001), 400],
    ])('refuses %p', async (identifier, status) => {
      current = person();
      expect((await post(identifier)).status).toBe(status);
      expect(resolver.resolve).not.toHaveBeenCalled();
    });

    it('gives 404 when no source knows the paper', async () => {
      current = person();
      resolver.resolve.mockResolvedValue(null);
      expect((await post('10.1234/x')).status).toBe(404);
    });

    it('limits lookups for each person', async () => {
      current = person();
      resolver.resolve.mockResolvedValue(null);
      for (let i = 0; i < 30; i++) expect((await post('10.1234/x')).status).toBe(404);
      expect((await post('10.1234/x')).status).toBe(429);
      current = person();
      expect((await post('10.1234/x')).status).toBe(404);
    });
  });
});
