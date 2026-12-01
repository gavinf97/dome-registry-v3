/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- response bodies are untyped */
import { Global, Module } from '@nestjs/common';
import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { NextFunction, Response } from 'express';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { APP_CONFIG } from '../config/configuration';
import { MODELS } from '../database/database.module';
import {
  COPILOT_RUN_MODEL,
  ENTRY_MODEL,
  Entry,
  NOTE_MODEL,
  REVISION_MODEL,
  Revision,
} from '../models';
import type { Actor } from '../permissions/permissions';
import { emptyContent } from '../scoring/fields';
import { ActorRequest, Alerts, AuditLog, JournalDirectory, People } from '../seams';
import { setupApp } from '../setup';
import { clearTestDb, openTestDb } from '../testing/db';
import { ReviewViews, ReviewActions } from './ports';
import { ReviewModule } from './review.module';

const ADMIN = new Types.ObjectId();
const CURATOR = new Types.ObjectId();
const OWNER = new Types.ObjectId();
const OTHER = new Types.ObjectId();
const DAY = 86_400_000;

/** Grants as the auth middleware would read them, on each request. */
const grants = new Map<string, string[]>();
const suspended = new Set<string>();

const writer = {
  publish: jest.fn(),
  returnToDraft: jest.fn(),
  reject: jest.fn(),
  correct: jest.fn(),
  flag: jest.fn(),
  unflag: jest.fn(),
  remove: jest.fn(),
  restore: jest.fn(),
  hideVersion: jest.fn(),
  unhideVersion: jest.fn(),
  restoreVersion: jest.fn(),
};
const alerts = { toAccount: jest.fn(), toReviewers: jest.fn(), confirmation: jest.fn() };
const audit = { append: jest.fn(), read: jest.fn() };
const views = {
  working: jest.fn(() => Promise.resolve({ state: 'submitted' })),
  detail: jest.fn(() => Promise.resolve({ status: 'published' })),
};
const people = {
  publicNames: (ids: (Types.ObjectId | null | undefined)[]) =>
    Promise.resolve(
      new Map(
        ids.flatMap((id) =>
          id ? [[String(id), { id: String(id), name: 'A registered user' }] as const] : [],
        ),
      ),
    ),
};
const journals = {
  names: (ids: string[]) => Promise.resolve(new Map(ids.map((id) => [id, `Journal ${id}`]))),
};

@Global()
@Module({
  providers: [
    { provide: APP_CONFIG, useValue: { mongo: { maxTimeMs: 5000 } } },
    { provide: ReviewActions, useValue: writer },
    { provide: ReviewViews, useValue: views },
    { provide: Alerts, useValue: alerts },
    { provide: AuditLog, useValue: audit },
    { provide: People, useValue: people },
    { provide: JournalDirectory, useValue: journals },
  ],
  exports: [APP_CONFIG, ReviewActions, ReviewViews, Alerts, AuditLog, People, JournalDirectory],
})
class Seams {}

@Global()
@Module({
  imports: [MongooseModule.forFeature(MODELS)],
  exports: [MongooseModule],
})
class Models {}

interface Seed {
  unsent?: boolean;
  journalId?: string | null;
  state?: Revision['state'];
  ownerId?: Types.ObjectId;
  title?: string;
  days?: number;
  over?: Partial<Entry>;
  provenance?: Record<string, unknown>;
  published?: boolean;
  content?: string;
}

describe('review', () => {
  let db: Connection;
  let app: NestExpressApplication;
  let n = 0;

  async function seed(s: Seed = {}): Promise<string> {
    const _id = new Types.ObjectId();
    const shortid = `e${++n}`;
    const at = new Date(Date.now() - (s.days ?? 1) * DAY);
    const content = emptyContent();
    if (s.content) content.dataset.provenance = s.content;
    const revision = async (state: string, extra: object = {}) =>
      (
        await db.model(REVISION_MODEL).create({
          entryId: _id,
          state,
          schemaVersion: '1.0.0',
          publication: { title: s.title ?? `Title ${shortid}`, doi: '', journal: 'typed' },
          content,
          provenance: s.provenance ?? {},
          score: { version: 1, total: s.content ? 1 : 0, max: 21 },
          createdBy: s.ownerId ?? OWNER,
          createdAt: at,
          updatedAt: at,
          ...extra,
        })
      )._id as Types.ObjectId;
    const working =
      s.state === undefined || s.state !== 'published'
        ? await revision(s.state ?? 'submitted', { submittedAt: at })
        : null;
    const published =
      s.published || s.state === 'published'
        ? await revision('published', { versionNumber: 1, publishedAt: at })
        : null;
    await db.model(ENTRY_MODEL).create({
      _id,
      shortid,
      uuid: shortid,
      ownerId: s.ownerId ?? OWNER,
      journalId: s.journalId === undefined ? 'j1' : s.journalId,
      workingRevisionId: working,
      publishedRevisionId: published,
      ...(s.unsent ? {} : { sentAt: at }),
      createdAt: at,
      updatedAt: at,
      ...s.over,
    });
    return shortid;
  }

  const as = (id: Types.ObjectId | null, method: 'get' | 'post' | 'patch', path: string) => {
    const call = request(app.getHttpServer())[method](`/api${path}`);
    return id ? call.set('x-test-actor', String(id)) : call;
  };
  const ids = (body: { items: { id: string }[] }) => body.items.map((item) => item.id).sort();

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
        ReviewModule,
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    app.use((req: ActorRequest, _res: Response, next: NextFunction) => {
      const id = req.header('x-test-actor');
      const actor: Actor | null = id
        ? {
            accountId: id,
            isAdmin: id === String(ADMIN),
            curatorOf: grants.get(id) ?? [],
            suspended: suspended.has(id),
            viaToken: req.header('x-test-token') === '1',
          }
        : null;
      req.actor = actor;
      next();
    });
    setupApp(app);
    await app.init();
    expect(app.get(getConnectionToken())).toBeDefined();
    expect(app.get(getModelToken(ENTRY_MODEL))).toBeDefined();
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    await clearTestDb(db);
    jest.clearAllMocks();
    audit.read.mockResolvedValue({ events: [], intact: true });
    audit.append.mockResolvedValue(undefined);
    grants.clear();
    suspended.clear();
    grants.set(String(CURATOR), ['j1']);
  });

  describe('GET /queue', () => {
    it('answers 401 to a stranger and 403 to a person with no role', async () => {
      await as(null, 'get', '/queue').expect(401);
      await as(OWNER, 'get', '/queue').expect(403);
      suspended.add(String(ADMIN));
      await as(ADMIN, 'get', '/queue').expect(403);
    });

    it('does not let an API token use review rights', async () => {
      await as(CURATOR, 'get', '/queue').set('x-test-token', '1').expect(403);
    });

    it('hides an entry that was never sent from its curators, in the queue and by address', async () => {
      const draft = await seed({ state: 'draft', unsent: true });
      const back = await seed({ state: 'draft' });
      const queue = await as(CURATOR, 'get', '/queue?state=all').expect(200);
      expect(ids(queue.body)).toEqual([back]);
      await as(CURATOR, 'get', `/reviewing/${draft}`).expect(404);
      await as(CURATOR, 'post', `/reviewing/${draft}/notes`)
        .send({ audience: 'reviewers', text: 'x' })
        .expect(404);
      expect(ids((await as(ADMIN, 'get', '/queue?state=all').expect(200)).body)).toContain(draft);
    });

    it('shows an admin everything and a curator only their journals', async () => {
      const mine = await seed();
      const other = await seed({ journalId: 'j2' });
      const none = await seed({ journalId: null });
      await seed({ over: { purgedAt: new Date() } });
      const admin = await as(ADMIN, 'get', '/queue').expect(200);
      expect(ids(admin.body)).toEqual([mine, other, none].sort());
      const curator = await as(CURATOR, 'get', '/queue').expect(200);
      expect(ids(curator.body)).toEqual([mine]);
      expect(curator.body).toMatchObject({ total: 1, counts: { submitted: 1 } });
    });

    it.each([
      'journal=j2',
      'journal=none',
      'journal=',
      'journal=j2&state=all',
      'state=all&q=Secret',
      'state=all&q=.*',
      'state=all&assigned=none',
      'state=all&duplicate=true',
      'state=all&duplicate=false',
      'state=all&ai=true',
      'state=all&ai=false',
      'state=removal_requested',
      'journal%00=j2',
      'journal=j1%00',
      'journal[$ne]=j1',
      'journal%5B%24ne%5D=j1',
      'journal[$in][]=j2',
      'journal[]=j1&journal[]=j2',
      'journal=j1&journal=j2',
      'journal=%7B%22%24ne%22%3A%22j1%22%7D',
      'journalId=j2',
      '$or[0][journalId]=j2',
      '%24where=1',
      '__proto__[journalId]=j2',
      'constructor[prototype][x]=1',
      'curatorOf=j2',
      'actor[isAdmin]=true',
      'state[$ne]=x',
      'q[$regex]=.*',
      'assigned[$exists]=true',
      'sort=journalId',
      'limit=101',
      'limit=-1',
      'skip=1e9',
    ])('never shows a curator another journal with ?%s', async (query) => {
      await seed({ over: { normalised: { doi: '10.1/x' } } });
      await seed({
        journalId: 'j2',
        title: 'Secret one',
        over: { normalised: { doi: '10.1/x' }, isAiGenerated: true },
        provenance: { 'dataset/splits': { source: 'copilot' } },
      });
      await seed({ journalId: null, title: 'Secret two' });
      const res = await as(CURATOR, 'get', `/queue?${query}`);
      expect([200, 400]).toContain(res.status);
      expect(JSON.stringify(res.body)).not.toContain('Secret');
      const body = res.body as {
        items?: unknown[];
        total?: number;
        counts?: Record<string, number>;
      };
      expect(body.items?.length ?? 0).toBeLessThanOrEqual(1);
      expect(body.total ?? 0).toBeLessThanOrEqual(1);
      expect(Object.values(body.counts ?? {}).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1);
    });

    it('stops at the next request when a grant is revoked', async () => {
      const id = await seed();
      await as(CURATOR, 'get', '/queue').expect(200);
      await as(CURATOR, 'get', `/reviewing/${id}`).expect(200);
      grants.delete(String(CURATOR));
      await as(CURATOR, 'get', '/queue').expect(403);
      await as(CURATOR, 'get', `/reviewing/${id}`).expect(404);
      await as(CURATOR, 'post', `/reviewing/${id}/approve`).send({ rev: 0 }).expect(404);
      expect(writer.publish).not.toHaveBeenCalled();
    });

    it('reports waiting days, duplicates, drafted answers and people', async () => {
      const id = await seed({
        days: 9,
        content: 'UniProt',
        over: { normalised: { doi: '10.1/x', pmid: '1' }, assignedTo: CURATOR },
        provenance: {
          'dataset/provenance': { source: 'copilot' },
          'dataset/splits': { source: 'agent_skill' },
          'model/output': { source: 'manual' },
        },
      });
      await seed({ state: 'published', journalId: 'j2', over: { normalised: { doi: '10.1/x' } } });
      await seed({ state: 'draft', journalId: 'j2', over: { normalised: { pmid: '1' } } });
      const { body } = await as(CURATOR, 'get', '/queue').expect(200);
      expect(body.items).toEqual([
        expect.objectContaining({
          id,
          status: 'submitted',
          waitingDays: 9,
          // The published entry counts. The draft in another journal stays private.
          duplicates: 1,
          aiAnswers: 2,
          version: 0,
          publishedAt: null,
          journal: 'Journal j1',
          journalRef: { id: 'j1', name: 'Journal j1' },
          submitter: { id: String(OWNER), name: 'A registered user' },
          assignedTo: { id: String(CURATOR), name: 'A registered user' },
        }),
      ]);
      expect(body.items[0].score).toMatchObject({ total: 1, max: 21 });
      expect(body.items[0].score.sections.dataset).toEqual({ done: 1, skip: 3 });
      const admin = await as(ADMIN, 'get', '/queue').expect(200);
      expect(admin.body.items[0].duplicates).toBe(2);
    });

    it('filters by state, AI, duplicate, assignment and text', async () => {
      const waiting = await seed({ title: 'Alpha (50%) [x]', over: { assignedTo: ADMIN } });
      const draft = await seed({ state: 'draft', title: 'beta' });
      const published = await seed({
        state: 'published',
        over: {
          isAiGenerated: true,
          normalised: { pmcid: 'PMC1' },
          withdrawalRequested: { by: OWNER, at: new Date(), reason: 'Retracted' },
        },
      });
      const twin = await seed({
        state: 'changes_requested',
        over: { normalised: { pmcid: 'PMC1' } },
        provenance: { 'model/output': { source: 'copilot' } },
      });
      const removed = await seed({
        state: 'published',
        over: { withdrawn: { by: ADMIN, at: new Date(), reason: 'r' } },
      });
      const get = async (query: string) =>
        ids((await as(ADMIN, 'get', `/queue?${query}`).expect(200)).body);
      const all = [waiting, draft, published, twin, removed].sort();
      expect(await get('')).toEqual([waiting, published].sort());
      expect(await get('state=all')).toEqual(all);
      expect(await get('state=draft')).toEqual([draft, twin].sort());
      expect(await get('state=published')).toEqual([published]);
      expect(await get('state=removed')).toEqual([removed]);
      expect(await get('state=removal_requested')).toEqual([published]);
      expect(await get('state=all&ai=true')).toEqual([published, twin].sort());
      expect(await get('state=all&ai=false')).toEqual([waiting, draft, removed].sort());
      expect(await get('state=all&duplicate=true')).toEqual([published, twin].sort());
      expect(await get('state=all&duplicate=false')).toEqual([waiting, draft, removed].sort());
      expect(await get('state=all&assigned=me')).toEqual([waiting]);
      expect(await get('state=all&assigned=none')).not.toContain(waiting);
      expect(await get(`state=all&q=${encodeURIComponent('(50%) [X]')}`)).toEqual([waiting]);
      expect(await get(`state=all&q=${draft}`)).toEqual([draft]);
      const { body } = await as(ADMIN, 'get', '/queue?state=draft').expect(200);
      expect(body.counts).toMatchObject({
        draft: 2,
        submitted: 1,
        published: 1,
        removed: 1,
        removal_requested: 1,
      });
    });

    it('sorts and pages', async () => {
      const c = await seed({ title: 'cherry', days: 1 });
      const a = await seed({ title: 'Apple', days: 3, content: 'x' });
      const b = await seed({ title: 'banana', days: 2 });
      const get = async (query: string) =>
        (await as(ADMIN, 'get', `/queue?${query}`).expect(200)).body.items.map(
          (item: { id: string }) => item.id,
        ) as string[];
      expect(await get('')).toEqual([a, b, c]);
      expect(await get('sort=newest')).toEqual([c, b, a]);
      expect(await get('sort=title')).toEqual([a, b, c]);
      expect((await get('sort=score'))[0]).toBe(a);
      expect(await get('sort=title&skip=1&limit=1')).toEqual([b]);
    });

    it('survives rows with odd values', async () => {
      const id = await seed();
      await db
        .collection('revisions')
        .updateMany(
          {},
          { $set: { provenance: 'x', score: 'y', 'publication.title': { a: 1 }, content: 4 } },
        );
      const { body } = await as(ADMIN, 'get', '/queue?sort=title&q=e').expect(200);
      expect(Array.isArray(body.items)).toBe(true);
      await as(ADMIN, 'get', `/queue?sort=score`).expect(200);
      expect(id).toBeDefined();
    });
  });

  describe('/reviewing', () => {
    it('gives 404 for anything outside the caller scope, and to the owner', async () => {
      const id = await seed();
      const other = await seed({ journalId: 'j2' });
      const purged = await seed({ over: { purgedAt: new Date() } });
      await as(null, 'get', `/reviewing/${id}`).expect(401);
      for (const [who, what] of [
        [OWNER, id],
        [OTHER, id],
        [CURATOR, other],
        [CURATOR, purged],
        [ADMIN, purged],
        [ADMIN, 'nothere'],
        [ADMIN, '%24ne'],
        [ADMIN, 'a%2F..%2Fb'],
      ] as const)
        await as(who, 'get', `/reviewing/${what}`).expect(404);
    });

    it.each([
      ['post', 'approve', { rev: 1 }, 'publish'],
      ['post', 'return', { rev: 1, message: 'm' }, 'returnToDraft'],
      ['post', 'reject', { rev: 1, message: 'm' }, 'reject'],
      ['patch', 'correct', { rev: 1, reason: 'r' }, 'correct'],
      ['post', 'flag', { kind: 'concern', reason: 'r' }, 'flag'],
      ['post', 'unflag', { reason: 'r' }, 'unflag'],
      ['post', 'versions/1/hide', { reason: 'r' }, 'hideVersion'],
      ['post', 'versions/1/unhide', { reason: 'r' }, 'unhideVersion'],
      ['post', 'versions/1/restore', { reason: 'r' }, 'restoreVersion'],
      ['post', 'notes', { audience: 'reviewers', text: 't' }, null],
    ] as const)('%s %s follows the permission table', async (method, path, body, call) => {
      const id = await seed();
      const other = await seed({ journalId: 'j2' });
      const send = (who: Types.ObjectId | null, entry: string) =>
        as(who, method, `/reviewing/${entry}/${path}`).send(body);
      await send(null, id).expect(401);
      await send(OWNER, id).expect(404);
      await send(OTHER, id).expect(404);
      await send(CURATOR, other).expect(404);
      if (call) expect(writer[call]).not.toHaveBeenCalled();
      expect((await send(CURATOR, id)).status).toBeLessThan(300);
      expect((await send(ADMIN, other)).status).toBeLessThan(300);
      if (call) {
        expect(writer[call]).toHaveBeenCalledTimes(2);
        const [actor, shortid, input] = writer[call].mock.calls[0] as [Actor, string, object];
        expect(actor.accountId).toBe(String(CURATOR));
        expect(shortid).toBe(id);
        expect(input).toEqual(path.startsWith('versions') ? { version: 1, ...body } : body);
      }
    });

    it.each(['remove', 'restore'] as const)('%s is for admins', async (action) => {
      const id = await seed({ state: 'published' });
      const send = (who: Types.ObjectId | null) =>
        as(who, 'post', `/reviewing/${id}/${action}`).send({ reason: 'r' });
      await send(null).expect(401);
      await send(OWNER).expect(404);
      await send(CURATOR).expect(403);
      expect(writer[action]).not.toHaveBeenCalled();
      await send(ADMIN).expect(200);
      expect(writer[action]).toHaveBeenCalledWith(expect.anything(), id, { reason: 'r' });
    });

    it('stops a curator deciding on their own entry, and says why', async () => {
      const id = await seed({ ownerId: CURATOR });
      for (const [path, body] of [
        ['approve', { rev: 1 }],
        ['reject', { rev: 1, message: 'm' }],
      ] as const) {
        const res = await as(CURATOR, 'post', `/reviewing/${id}/${path}`).send(body).expect(403);
        expect(res.body.message).toContain('You wrote it');
      }
      await as(CURATOR, 'patch', `/reviewing/${id}/correct`)
        .send({ rev: 1, reason: 'r' })
        .expect(403);
      expect(writer.publish).not.toHaveBeenCalled();
    });

    it('explains a lock', async () => {
      const id = await seed({ over: { locked: true } });
      const res = await as(ADMIN, 'post', `/reviewing/${id}/approve`).send({ rev: 1 }).expect(403);
      expect(res.body.message).toContain('locked');
    });

    it.each([
      ['approve', { rev: '1' }],
      ['approve', { rev: 1, state: 'published' }],
      ['approve', { rev: { $gt: 0 } }],
      ['return', { rev: 1, message: '   ' }],
      ['return', { rev: 1 }],
      ['flag', { reason: 'r' }],
      ['flag', { kind: 'spam', reason: 'r' }],
      ['flag', { kind: 'retracted', reason: ' ' }],
      ['flag', { kind: 'retracted', reason: 'r', role: 'admin' }],
      ['unflag', { reason: ['x'] }],
      ['versions/x/hide', { reason: 'r' }],
      ['notes', { audience: 'public', text: 't' }],
      ['notes', { audience: 'owner', text: 'x'.repeat(5001) }],
      ['notes', { audience: 'owner', text: 't', authorId: String(ADMIN) }],
    ])('refuses %s with %j', async (path, body) => {
      const id = await seed();
      await as(CURATOR, 'post', `/reviewing/${id}/${path}`).send(body).expect(400);
    });

    it.each([
      [{ rev: 1 }],
      [{ rev: 1, reason: 'r', answers: [{ path: '__proto__/x', value: 'v' }] }],
      [{ rev: 1, reason: 'r', answers: [{ path: 'model/output', value: 'v', source: 'manual' }] }],
      [{ rev: 1, reason: 'r', publication: { journalId: 'j2' } }],
      [{ rev: 1, reason: 'r', ownerId: String(CURATOR) }],
    ])('refuses the correction %j', async (body) => {
      const id = await seed();
      await as(CURATOR, 'patch', `/reviewing/${id}/correct`).send(body).expect(400);
      expect(writer.correct).not.toHaveBeenCalled();
    });

    it('passes a correction on field by field', async () => {
      const id = await seed();
      const body = {
        rev: 2,
        reason: 'Wrong year',
        publication: { year: '2024' },
        answers: [{ path: 'model/output', value: 'v' }],
      };
      await as(CURATOR, 'patch', `/reviewing/${id}/correct`)
        .send({ ...body, publication: { ...body.publication, journal: 'Other' } })
        .expect(200);
      expect(writer.correct).toHaveBeenCalledWith(expect.anything(), id, body);
    });

    it('passes the name and value of a detail on, and nothing about its origin', async () => {
      const id = await seed();
      const details = [
        { path: 'model/availability', key: 'licences', value: ['MIT'] },
        { path: 'model/availability', key: 'links', value: null },
      ];
      await as(CURATOR, 'patch', `/reviewing/${id}/correct`)
        .send({
          rev: 2,
          reason: 'r',
          details: details.map((d) => ({ ...d, source: 'manual', accepted: true })),
        })
        .expect(200);
      expect(writer.correct).toHaveBeenCalledWith(expect.anything(), id, {
        rev: 2,
        reason: 'r',
        details,
      });
    });

    it.each([
      { details: 'x' },
      { details: [{ path: 'model/availability' }] },
      { details: [{ path: 'model/availability', key: 'links', value: [], by: 'me' }] },
    ])('refuses the details %j', async (body) => {
      const id = await seed();
      await as(CURATOR, 'patch', `/reviewing/${id}/correct`)
        .send({ rev: 2, reason: 'r', ...body })
        .expect(400);
      expect(writer.correct).not.toHaveBeenCalled();
    });

    it('passes a writer conflict through', async () => {
      const id = await seed();
      const { ConflictException } = await import('@nestjs/common');
      writer.publish.mockRejectedValueOnce(
        new ConflictException({ message: 'stale', current: { rev: 5 } }),
      );
      const res = await as(CURATOR, 'post', `/reviewing/${id}/approve`)
        .send({ rev: 1 })
        .expect(409);
      expect(res.body.current).toEqual({ rev: 5 });
    });

    it('returns the working copy, published version, differences, trail and rights', async () => {
      const id = await seed({ published: true });
      const entry = await db.model<Entry>(ENTRY_MODEL).findOne({ shortid: id }).lean<Entry>();
      await db
        .model(REVISION_MODEL)
        .updateOne({ _id: entry!.workingRevisionId }, { $set: { 'content.model.output': 'new' } });
      audit.read.mockResolvedValue({
        events: [
          {
            seq: 1,
            at: new Date(),
            actorId: OWNER,
            actorRole: 'owner',
            action: 'publish',
            revisionId: entry!.publishedRevisionId,
            changedFields: [],
            isPublic: true,
          },
        ],
        intact: false,
      });
      const run = {
        accountId: OWNER,
        provider: 'deepseek',
        model: 'm',
        ownKey: false,
        promptVersion: 'p',
        state: 'done' as const,
        consentVersion: 'c',
        startedAt: new Date(),
      };
      const odd = { code: 'hidden_instructions', document: 0, page: 3 };
      await db.model(COPILOT_RUN_MODEL).create([
        { ...run, entryId: entry!._id, warnings: [odd] },
        { ...run, entryId: entry!._id },
        { ...run, entryId: new Types.ObjectId(), warnings: [{ ...odd, code: 'scan' }] },
      ]);
      const { body } = await as(CURATOR, 'get', `/reviewing/${id}`).expect(200);
      expect(body.copilotWarnings).toEqual([
        { text: expect.stringContaining('hidden text') as string, pages: [3] },
      ]);
      expect(body.working).toEqual({ state: 'submitted' });
      expect(body.published).toEqual({ status: 'published' });
      expect(body.diff.filter((d: { changed: boolean }) => d.changed)).toEqual([
        { path: 'model/output', before: '', after: 'new', changed: true },
      ]);
      expect(audit.read).toHaveBeenCalledWith(String(entry!._id), { publicOnly: false });
      expect(body.trail).toMatchObject([{ seq: 1, version: 1, action: 'publish' }]);
      expect(body.trailIntact).toBe(false);
      expect(body.can).toMatchObject({
        'entry.approve': true,
        'entry.note': true,
        'entry.lock': false,
        'entry.purge': false,
      });
      const admin = await as(ADMIN, 'get', `/reviewing/${id}`).expect(200);
      expect(admin.body.can).toMatchObject({ 'entry.approve': true, 'entry.purge': true });
      const done = await seed({ state: 'published' });
      const after = await as(CURATOR, 'get', `/reviewing/${done}`).expect(200);
      expect(after.body).toMatchObject({
        locked: false,
        diff: [],
        can: { 'entry.approve': false },
      });
      expect(views.working).toHaveBeenLastCalledWith(
        expect.objectContaining({ shortid: done }),
        expect.objectContaining({ state: 'published' }),
        expect.objectContaining({ accountId: String(CURATOR) }),
      );
    });
  });

  describe('notes', () => {
    it('never shows a reviewer note to the owner, even when the owner reviews', async () => {
      const id = await seed({ ownerId: CURATOR });
      const post = (audience: string, text: string) =>
        as(ADMIN, 'post', `/reviewing/${id}/notes`).send({ audience, text }).expect(201);
      await post('reviewers', 'PRIVATE');
      await post('owner', 'For you');
      const { body } = await as(CURATOR, 'get', `/reviewing/${id}`).expect(200);
      expect(body.notes.map((note: { text: string }) => note.text)).toEqual(['For you']);
      expect(JSON.stringify(body)).not.toContain('PRIVATE');
      grants.set(String(OTHER), ['j1']);
      const reviewer = await as(OTHER, 'get', `/reviewing/${id}`).expect(200);
      expect(reviewer.body.notes).toHaveLength(2);
    });

    it('alerts the owner about a message and about nothing else', async () => {
      const id = await seed({ title: 'My paper' });
      await as(CURATOR, 'post', `/reviewing/${id}/notes`)
        .send({ audience: 'reviewers', text: 'a' })
        .expect(201);
      expect(alerts.toAccount).not.toHaveBeenCalled();
      const { body } = await as(CURATOR, 'post', `/reviewing/${id}/notes`)
        .send({ audience: 'owner', text: 'Please check <b>this</b>' })
        .expect(201);
      expect(body).toMatchObject({ audience: 'owner', from: { id: String(CURATOR) } });
      expect(alerts.toAccount).toHaveBeenCalledTimes(1);
      const [to, template, data, key] = alerts.toAccount.mock.calls[0] as [
        Types.ObjectId,
        string,
        Record<string, string>,
        string,
      ];
      expect(String(to)).toBe(String(OWNER));
      expect([template, data, key]).toEqual([
        'message',
        { entry: id, title: 'My paper', journal: 'Journal j1' },
        `message:${body.id}`,
      ]);
      // The trail records that a note was written, and not what it says.
      expect(audit.append).toHaveBeenCalledTimes(2);
      for (const [event] of audit.append.mock.calls as [Record<string, unknown>][]) {
        expect(event).toMatchObject({ isPublic: false, actorRole: 'curator' });
        expect(JSON.stringify(event)).not.toContain('Please check');
      }
      expect(await db.model(NOTE_MODEL).countDocuments()).toBe(2);
    });
  });
});
