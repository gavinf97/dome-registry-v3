import type { CopilotOptionsDto, KeptRunDto, LatestRunDto } from './copilot.dto';
import { checkAnswer, checkDetail, DraftedAnswer, DraftedDetail } from '../common/copilot-proof';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, request, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Connection, Model, Types } from 'mongoose';
import supertest from 'supertest';
import { APP_CONFIG } from '../config/configuration';
import * as m from '../models';
import { emptyContent } from '../scoring/fields';
import { ActorRequest, IdentifierResolver, Resolved } from '../seams';
import { Actor } from '../permissions/permissions';
import { setupApp } from '../setup';
import { clearTestDb, openTestDb } from '../testing/db';
import { CopilotModule } from './copilot.module';
import { MAX_CUSTOM_RUNS, MAX_RUN_USD } from './copilot.service';
import { OWN_KEY_PRESETS } from './presets';
import { CONSENT_VERSION } from './disclosure';
import { uploads } from './upload';
import { CopilotClient } from './upstream';
import { dayOf } from './spend.service';

const KEY = `own-canary-${'k'.repeat(20)}`;
const SHARED = 's'.repeat(40);
const RELAY = 'r'.repeat(64);
/** A model of the person's own, at a company we know and at any other host. */
const OPENAI = { choice: 'own', baseUrl: 'https://api.openai.com/v1', model: 'a-model' };
const CUSTOM = { choice: 'own', baseUrl: 'https://llm.example.org/v1', model: 'org/a-model' };
const PDF = Buffer.from(`%PDF-1.4\n${'x'.repeat(5000)}`);
const answer = {
  type: 'answer',
  path: 'dataset/splits',
  value: 'v',
  quote: null,
  page: null,
  document: 0,
  quoteVerified: false,
};
const started = {
  type: 'started',
  model: 'deepseek-flash',
  promptVersion: 'p2',
  pages: 1,
  characters: 9,
};
const usage = { type: 'usage', inputTokens: 100, outputTokens: 10, costUsd: 0.01 };
const GOOD = [started, answer, usage, { type: 'done', answers: 1 }];

interface Seen {
  headers: IncomingMessage['headers'];
  body: string;
}

describe('Copilot routes', () => {
  let db: Connection;
  let app: NestExpressApplication;
  let fake: Server;
  let seen: Seen[];
  let actor: Actor | null;
  let respond: (res: ServerResponse) => void;
  let closed: number;
  let health: Record<string, unknown>;
  let fullText: string | null;
  let asked: string[];
  let resolve: (id: string) => Promise<Partial<Resolved> | null>;
  let entries: Model<m.Entry>;
  let runs: Model<m.CopilotRun>;
  let days: Model<m.SpendDay>;
  const owner = new Types.ObjectId();
  const config = {
    signingKey: 'k'.repeat(64),
    copilot: {
      url: '',
      sharedKey: SHARED,
      relayKey: RELAY as string | undefined,
      dailyRunsPerUser: 3,
      dailySpendCapUsd: 2,
    },
  };
  const logged: string[] = [];

  const person = (over: Partial<Actor> = {}): Actor => ({
    accountId: owner.toHexString(),
    isAdmin: false,
    curatorOf: [],
    ...over,
  });
  const send = (res: ServerResponse, events: object[]): void => {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.end(events.map((e) => JSON.stringify(e) + '\n').join(''));
  };

  // A folder of its own, so an interrupted run cannot affect the next one.
  const folder = mkdtempSync(join(tmpdir(), 'registry-copilot-test-'));

  beforeAll(async () => {
    uploads.root = folder;
    db = await openTestDb();
    entries = db.model<m.Entry>(m.ENTRY_MODEL);
    runs = db.model<m.CopilotRun>(m.COPILOT_RUN_MODEL);
    days = db.model<m.SpendDay>(m.SPEND_DAY_MODEL);
    fake = createServer((req, res) => {
      if (req.url === '/health') {
        res.end(JSON.stringify(health));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('close', () => closed++);
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        seen.push({ headers: req.headers, body: Buffer.concat(chunks).toString('latin1') });
        respond(res);
      });
    });
    await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
    config.copilot.url = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;

    const builder = Test.createTestingModule({
      imports: [
        {
          module: class Globals {},
          global: true,
          providers: [
            { provide: APP_CONFIG, useValue: config },
            {
              provide: IdentifierResolver,
              useValue: {
                fullText: (pmcid: string) => {
                  asked.push(`fullText ${pmcid}`);
                  return Promise.resolve(fullText);
                },
                resolve: (id: string) => {
                  asked.push(`resolve ${id}`);
                  return resolve(id);
                },
              },
            },
            ...[
              m.ENTRY_MODEL,
              m.REVISION_MODEL,
              m.COPILOT_RUN_MODEL,
              m.COPILOT_ANSWERS_MODEL,
              m.SPEND_DAY_MODEL,
            ].map((name) => ({ provide: getModelToken(name), useValue: db.model(name) })),
          ],
          exports: [
            APP_CONFIG,
            IdentifierResolver,
            ...[
              m.ENTRY_MODEL,
              m.REVISION_MODEL,
              m.COPILOT_RUN_MODEL,
              m.COPILOT_ANSWERS_MODEL,
              m.SPEND_DAY_MODEL,
            ].map((name) => getModelToken(name)),
          ],
        },
        CopilotModule,
      ],
    });
    const compiled = await builder.compile();
    app = compiled.createNestApplication<NestExpressApplication>();
    app.use((req: ActorRequest, _res: unknown, next: () => void) => {
      // Tests with several people at once name the person in a header.
      const id = req.get('x-test-account');
      req.actor = id ? person({ accountId: id, isAdmin: true }) : actor;
      next();
    });
    setupApp(app);
    await app.listen(0, '127.0.0.1');
    for (const level of ['log', 'warn', 'error', 'debug'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      });
  });

  beforeEach(async () => {
    await clearTestDb(db);
    seen = [];
    closed = 0;
    fullText = null;
    asked = [];
    resolve = () => Promise.resolve(null);
    actor = person();
    health = {
      status: 'ok',
      defaultModel: 'deepseek-flash',
      defaultAvailable: true,
      promptVersion: 'p1',
      relayAvailable: true,
    };
    config.copilot.relayKey = RELAY;
    respond = (res) => send(res, GOOD);
    Reflect.deleteProperty(app.get(CopilotClient), 'cached');
    await makeEntry('mine');
  });

  afterAll(async () => {
    // First, so a run that a failed test left open cannot hold up the end.
    fake.closeAllConnections();
    fake.close();
    app.getHttpServer().closeAllConnections();
    await app.close();
    uploads.root = tmpdir();
    rmSync(folder, { recursive: true, force: true });
    await clearTestDb(db);
    await db.close();
  });

  async function makeEntry(
    shortid: string,
    over: Partial<m.Entry> = {},
    state: m.RevisionState = 'draft',
    ids: Partial<m.Publication> = { pmcid: 'PMC1' },
  ): Promise<void> {
    const now = new Date();
    const _id = new Types.ObjectId();
    const revision = await db.model<m.Revision>(m.REVISION_MODEL).create({
      entryId: _id,
      state,
      schemaVersion: '1.0.0',
      publication: { title: 'Sorting invented marbles', ...ids },
      content: emptyContent(),
      score: {},
      createdAt: now,
      updatedAt: now,
    });
    await entries.create({
      _id,
      shortid,
      uuid: shortid,
      ownerId: owner,
      workingRevisionId: revision._id,
      createdAt: now,
      updatedAt: now,
      ...over,
    });
  }

  const post = (fields: Record<string, string> = {}, files: Buffer[] = [PDF], key?: string) => {
    let r = supertest(app.getHttpServer()).post('/api/copilot/runs');
    if (key) r = r.set('X-Model-Key', key);
    const all = { entryId: 'mine', choice: 'default', consentVersion: CONSENT_VERSION, ...fields };
    for (const [name, value] of Object.entries(all)) if (value) r = r.field(name, value);
    for (const file of files) r = r.attach('pdf', file, 'a.pdf');
    return r.buffer(true).parse((res, done) => {
      let text = '';
      res.on('data', (c: Buffer) => (text += c.toString()));
      res.on('end', () => done(null, text));
    });
  };
  const text = (res: { body: unknown }): string => res.body as string;
  const events = (res: { body: unknown }): Record<string, unknown>[] =>
    text(res)
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Record<string, unknown>);
  const spent = async (): Promise<number> =>
    (await days.findById(dayOf(new Date())).lean())?.reservedUsd ?? 0;
  const leftovers = (): string[] => readdirSync(folder);
  async function until(check: () => boolean | Promise<boolean>): Promise<void> {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('It did not happen in time');
  }

  it('streams the events, adds the run id and records the run', async () => {
    const res = await post().expect(200);
    expect(res.headers['content-type']).toContain('application/x-ndjson');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-accel-buffering']).toBe('no');
    const out = events(res);
    const run = (await runs.findOne().lean())!;
    expect(out[0]).toEqual({ ...started, runId: run._id.toHexString() });
    const { proof, ...sent } = out.find((e) => e.type === 'answer')!;
    expect(sent).toEqual(GOOD.find((e) => e.type === 'answer'));
    const answer = { ...sent, runId: run._id.toHexString() } as unknown as DraftedAnswer;
    expect(checkAnswer(config.signingKey, answer, proof as string)).toEqual({
      quoteVerified: false,
    });
    expect(out.filter((e) => e.type !== 'answer').slice(1)).toEqual(
      GOOD.filter((e) => e.type !== 'answer').slice(1),
    );
    expect(run).toMatchObject({
      accountId: owner,
      provider: 'deepseek',
      model: 'deepseek-flash',
      ownKey: false,
      // What the run says, which can differ from what the service uses now.
      promptVersion: 'p2',
      state: 'done',
      consentVersion: CONSENT_VERSION,
      inputTokens: 100,
      outputTokens: 10,
      costUsd: 0.01,
    });
    expect(await spent()).toBeCloseTo(0.01, 6);
    expect(seen[0]!.headers['x-copilot-key']).toBe(SHARED);
    expect(seen[0]!.headers['x-model-key']).toBeUndefined();
    expect(seen[0]!.body).toContain(PDF.toString('latin1'));
    expect(seen[0]!.body).toContain('"maxCostUsd":0.2');
    expect(seen[0]!.body).toContain('Sorting invented marbles');
    await until(() => leftovers().length === 0);
  });

  it('takes any number of files', async () => {
    const res = await post(
      {},
      Array.from({ length: 40 }, () => PDF),
    ).expect(200);
    expect(events(res).at(-1)).toEqual({ type: 'done', answers: 1 });
    expect(seen[0]!.body.split('%PDF-1.4').length - 1).toBe(40);
  });

  it('sends several files in order', async () => {
    const other = Buffer.from(`%PDF-1.4 second ${'y'.repeat(2000)}`);
    await post({}, [PDF, other]).expect(200);
    const body = seen[0]!.body;
    expect(body.indexOf('xxxx')).toBeLessThan(body.indexOf('second'));
  });

  it('uses an own key for that run only, and stores no cost', async () => {
    const res = await post(
      { choice: 'own', baseUrl: 'https://api.anthropic.com/v1/', model: 'claude-haiku-5-5' },
      [PDF],
      KEY,
    ).expect(200);
    expect(seen[0]!.headers['x-model-key']).toBe(KEY);
    expect(seen[0]!.body).not.toContain(KEY);
    expect(seen[0]!.body).toContain(
      '"provider":"own","baseUrl":"https://api.anthropic.com/v1","model":"claude-haiku-5-5"',
    );
    expect(seen[0]!.body).not.toContain('ticket');
    expect(text(res)).not.toContain(KEY);
    const run = await runs.findOne().lean();
    expect(run).toMatchObject({
      ownKey: true,
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      host: 'api.anthropic.com',
    });
    expect(JSON.stringify(run)).not.toContain(KEY);
    expect(await days.countDocuments()).toBe(0);
  });

  it('never sends an own key with the default model', async () => {
    await post({}, [PDF], KEY).expect(200);
    expect(seen[0]!.headers['x-model-key']).toBeUndefined();
  });

  it('leaves out a line that holds the key or an unknown field', async () => {
    respond = (res) =>
      send(res, [
        started,
        { ...answer, value: `your key is ${KEY}` },
        { ...answer, role: 'admin' },
        { type: 'done', answers: 0 },
      ]);
    const res = await post(OPENAI, [PDF], KEY).expect(200);
    expect(events(res).map((e) => e.type)).toEqual(['started', 'done']);
    expect(logged.join('\n')).not.toContain(KEY);
  });

  describe('a model at another host', () => {
    it('gets a ticket for that host and run, and the record names the host', async () => {
      const typed = { ...CUSTOM, baseUrl: 'https://LLM.Example.org:443/v1/chat/completions' };
      await post(typed, [PDF], KEY).expect(200);
      const run = (await runs.findOne().lean())!;
      expect(run).toMatchObject({
        ownKey: true,
        provider: 'custom',
        host: 'llm.example.org',
        model: 'org/a-model',
        consentVersion: CONSENT_VERSION,
      });
      const body = seen[0]!.body;
      expect(body).toContain('"baseUrl":"https://llm.example.org/v1"');
      const ticket = /"ticket":"([^"]+)"/.exec(body)![1]!;
      const [part, mark] = ticket.split('.') as [string, string];
      expect(createHmac('sha256', RELAY).update(part).digest('base64url')).toBe(mark);
      const { exp, ...rest } = JSON.parse(Buffer.from(part, 'base64url').toString()) as {
        exp: number;
      };
      expect(rest).toEqual({ runId: run._id.toHexString(), base: 'https://llm.example.org/v1' });
      expect(exp - Date.now() / 1000).toBeGreaterThan(1500);
      expect(exp - Date.now() / 1000).toBeLessThan(1900);
      expect(seen[0]!.headers['x-model-key']).toBe(KEY);
      for (const place of [body, JSON.stringify(run), ...logged]) {
        expect(place).not.toContain(RELAY);
        expect(place).not.toContain(KEY);
      }
      // The record and the log hold the host and never the path.
      for (const place of [JSON.stringify(run), ...logged]) expect(place).not.toContain('/v1');
      expect((await latest())!.host).toBe('llm.example.org');
    });

    it('is not named with the default model', async () => {
      await post().expect(200);
      expect((await runs.findOne().lean())!.host).toBeUndefined();
      expect((await latest())!.host).toBeUndefined();
      expect(seen[0]!.body).not.toContain('ticket');
    });

    it.each([
      'http://llm.example.org/v1',
      'https://llm.example.org:8443/v1',
      'https://user:pass@llm.example.org/v1',
      'https://llm.example.org/v1?key=x',
      'https://127.0.0.1/v1',
      'https://[::1]/v1',
      'https://2130706433/v1',
      'https://registry-ws/v1',
      'https://metadata.google.internal/v1',
      'https://api.openai.com@llm.example.org/v1',
      `https://llm.example.org/${'a'.repeat(200)}`,
    ])('refuses the address %s', async (baseUrl) => {
      const res = await post({ ...CUSTOM, baseUrl }, [PDF], KEY).expect(400);
      expect(text(res)).not.toContain(KEY);
      expect(seen).toHaveLength(0);
      expect(await runs.countDocuments()).toBe(0);
    });

    it('needs an address', async () => {
      const res = await post({ ...CUSTOM, baseUrl: '' }, [PDF], KEY).expect(400);
      expect(text(res)).toContain('API address');
    });

    it('takes every field of the form at once', async () => {
      fullText = 'Open words of the paper';
      const all = { ...CUSTOM, task: 'answers', pipeline: '1', useOpenFullText: 'true' };
      await post(all, [], KEY).expect(200);
      expect(seen).toHaveLength(1);
      expect(seen[0]!.body).toContain('"pipeline":"1"');
    });

    it('chooses how to draft only with an own model, and only as offered', async () => {
      await post({ ...OPENAI, pipeline: '3' }, [PDF], KEY).expect(400);
      await post({ pipeline: '1' }).expect(400);
      expect(seen).toHaveLength(0);
      await post(OPENAI, [PDF], KEY).expect(200);
      expect(seen[0]!.body).not.toContain('pipeline');
    });

    describe('modes by name', () => {
      const MODES = [
        { id: 'large', label: 'Large model', version: '1.0.0' },
        { id: 'small', label: 'Small model', version: '1.0.0' },
        { id: 'short-context', label: 'Short context', version: '1.0.0' },
        { id: 'details', label: 'Paper details', version: '1.0.0' },
      ];

      it('sends the name to a service that lists modes, from the name or the old number', async () => {
        health = { ...health, modes: MODES };
        await post({ ...OPENAI, mode: 'small' }, [PDF], KEY).expect(200);
        await post({ ...OPENAI, pipeline: '1' }, [PDF], KEY).expect(200);
        await post({ ...OPENAI, mode: 'short-context' }, [PDF], KEY).expect(200);
        expect(seen.map((s) => /"mode":"([a-z-]+)"/.exec(s.body)?.[1])).toEqual([
          'small',
          'small',
          'short-context',
        ]);
        for (const s of seen) expect(s.body).not.toContain('pipeline');
      });

      it('sends the old number to a service that lists no modes', async () => {
        await post({ ...OPENAI, mode: 'large' }, [PDF], KEY).expect(200);
        expect(seen[0]!.body).toContain('"pipeline":"2"');
        expect(seen[0]!.body).not.toContain('"mode"');
      });

      it('refuses a mode with a built-in model, two that disagree, and one the service lacks', async () => {
        await post({ mode: 'large' }).expect(400);
        await post({ choice: 'deepseek', mode: 'small' }).expect(400);
        await post({ ...OPENAI, mode: 'large', pipeline: '1' }, [PDF], KEY).expect(400);
        await post({ ...OPENAI, mode: 'pipeline-2' }, [PDF], KEY).expect(400);
        await post({ ...OPENAI, mode: 'short-context' }, [PDF], KEY).expect(400);
        expect(seen).toHaveLength(0);
        expect(await runs.countDocuments()).toBe(0);
      });

      it('never sends a mode for the details', async () => {
        health = { ...health, modes: MODES };
        await post({ ...OPENAI, task: 'details', mode: 'small' }, [PDF], KEY).expect(200);
        expect(seen[0]!.body).not.toContain('"mode"');
        expect(seen[0]!.body).not.toContain('pipeline');
      });

      it('lists the modes to a visitor who is not signed in', async () => {
        actor = null;
        health = { ...health, modes: [...MODES, { id: 'Bad', label: 'x', version: '1' }] };
        const res = await supertest(app.getHttpServer()).get('/api/copilot/modes').expect(200);
        expect(res.body).toEqual({ modes: MODES });
        await supertest(app.getHttpServer()).get('/api/copilot/options').expect(401);
      });

      it('keeps the prompt version of a run for the page', async () => {
        respond = (res) =>
          send(res, [
            { ...started, promptVersion: 'small@1.0.0' },
            answer,
            usage,
            { type: 'done', answers: 1 },
          ]);
        await post({ ...OPENAI, mode: 'small' }, [PDF], KEY).expect(200);
        expect((await latest())!.promptVersion).toBe('small@1.0.0');
      });
    });

    it('has a daily limit of its own', async () => {
      const past = { accountId: owner, entryId: new Types.ObjectId(), provider: 'custom' };
      const rest = { model: 'm', ownKey: true, promptVersion: 'p', consentVersion: 'c' };
      const row = { ...past, ...rest, state: 'done', startedAt: new Date() };
      await runs.insertMany(Array.from({ length: MAX_CUSTOM_RUNS - 1 }, () => ({ ...row })));
      await post(CUSTOM, [PDF], KEY).expect(200);
      const res = await post(CUSTOM, [PDF], KEY).expect(429);
      expect(text(res)).toContain('your own addresses');
      expect(await runs.countDocuments()).toBe(MAX_CUSTOM_RUNS);
      // Known companies and the default model have their own limits.
      await post(OPENAI, [PDF], KEY).expect(200);
      await post().expect(200);
    });
  });

  it('keeps the key out of every error and log line', async () => {
    const bodies: string[] = [];
    const keep = (res: { body: unknown }): void => void bodies.push(text(res));
    keep(await post(OPENAI, [PDF], `${KEY} with space`));
    keep(await post({ ...OPENAI, model: 'bad//model' }, [PDF], KEY));
    keep(await post({ choice: KEY }, [PDF], KEY));
    keep(await post(OPENAI, [Buffer.from('nope')], KEY));
    respond = (res) => {
      res.writeHead(500);
      res.end(`failure with ${KEY}`);
    };
    keep(await post(OPENAI, [PDF], KEY));
    respond = (res) => {
      res.writeHead(400);
      res.end(JSON.stringify({ detail: `bad ${KEY}` }));
    };
    keep(await post(OPENAI, [PDF], KEY));
    respond = (res) => res.destroy();
    keep(await post(OPENAI, [PDF], KEY));
    for (const place of [...bodies, ...logged]) expect(place).not.toContain(KEY);
    expect(JSON.stringify(await runs.find().lean())).not.toContain(KEY);
  });

  describe('who may run it', () => {
    it.each<[string, Actor | null, number]>([
      ['nobody signed in', null, 401],
      ['an API token', person({ viaToken: true }), 403],
      ['a suspended person', person({ suspended: true }), 403],
      ['a stranger', person({ accountId: new Types.ObjectId().toHexString() }), 404],
      [
        'a curator of another journal',
        person({ accountId: new Types.ObjectId().toHexString(), curatorOf: ['J2'] }),
        404,
      ],
      ['the owner', person(), 200],
      ['an admin', person({ accountId: new Types.ObjectId().toHexString(), isAdmin: true }), 200],
    ])('%s', async (_name, who, status) => {
      actor = who;
      await post().expect(status);
      expect(seen).toHaveLength(status === 200 ? 1 : 0);
      expect(await runs.countDocuments()).toBe(status === 200 ? 1 : 0);
      if (status !== 200) await until(() => leftovers().length === 0);
    });

    it('a curator of the journal may read a sent entry and not edit it', async () => {
      await makeEntry('journal', { journalId: 'J1', sentAt: new Date() });
      await makeEntry('unsent', { journalId: 'J1' });
      actor = person({ accountId: new Types.ObjectId().toHexString(), curatorOf: ['J1'] });
      await post({ entryId: 'journal' }).expect(403);
      await post({ entryId: 'unsent' }).expect(404);
    });

    it('a locked entry, an entry in review and a missing entry are refused', async () => {
      await makeEntry('locked', { locked: true });
      await makeEntry('review', {}, 'submitted');
      await makeEntry('purged', { purgedAt: new Date() });
      await post({ entryId: 'locked' }).expect(403);
      await post({ entryId: 'review' }).expect(409);
      await post({ entryId: 'purged' }).expect(404);
      await post({ entryId: 'none' }).expect(404);
      expect(seen).toHaveLength(0);
    });
  });

  it.each<[string, Record<string, string>, Buffer[], number]>([
    ['another notice version', { consentVersion: 'old' }, [PDF], 409],
    ['no notice version', { consentVersion: '' }, [PDF], 400],
    ['an unknown choice', { choice: 'evil' }, [PDF], 400],
    ['an own model with no key', OPENAI, [PDF], 400],
    ['a company in place of an address', { ...OPENAI, choice: 'openai' }, [PDF], 400],
    ['a model for the default', { model: 'other' }, [PDF], 400],
    ['an address for the default', { baseUrl: OPENAI.baseUrl }, [PDF], 400],
    ['an unknown field', { ticket: 'x' }, [PDF], 400],
    ['an operator in the id', { entryId: '{"$ne":1}' }, [PDF], 400],
    ['no file', {}, [], 400],
    ['a file and open text', { useOpenFullText: 'true' }, [PDF], 400],
    ['no open text', { useOpenFullText: 'true' }, [], 422],
    ['a file that is not a PDF', {}, [Buffer.from('<html>')], 415],
    ['a large file that is not a PDF', {}, [Buffer.alloc(3_000_000, 65)], 415],
    ['a file over the limit', {}, [Buffer.concat([PDF, Buffer.alloc(20 * 1024 * 1024)])], 413],
    ['a long field', { consentVersion: 'x'.repeat(2000) }, [PDF], 413],
  ])('refuses %s', async (_name, fields, files, status) => {
    const res = await post(fields, files);
    expect([status, status === 413 ? 400 : status]).toContain(res.status);
    expect(text(res)).toContain('message');
    expect(seen).toHaveLength(0);
    expect(await runs.countDocuments()).toBe(0);
    expect(await spent()).toBe(0);
    await until(() => leftovers().length === 0);
  });

  it('refuses an own key with no model name', async () => {
    const res = await post({ ...OPENAI, model: '' }, [PDF], KEY).expect(400);
    expect(text(res)).toContain('name of the model');
    expect(text(res)).not.toContain(KEY);
    expect(seen).toHaveLength(0);
    expect(await runs.countDocuments()).toBe(0);
  });

  it('refuses a body that is not a form', async () => {
    await supertest(app.getHttpServer())
      .post('/api/copilot/runs')
      .send({ entryId: 'mine' })
      .expect(415);
  });

  it('sends open full text in place of a file', async () => {
    fullText = 'Open words of the paper';
    await post({ useOpenFullText: 'true' }, []).expect(200);
    expect(seen[0]!.body).toContain('Open words of the paper');
    expect(seen[0]!.body).not.toContain('name="pdf"');
  });

  describe('open full text with no PMCID on the entry', () => {
    const DOI = '10.5555/marbles';
    const run = () => post({ entryId: 'nopmc', useOpenFullText: 'true' }, []);
    const answer = (normalised: Resolved['normalised'], open: boolean) => () =>
      Promise.resolve({ normalised, fullText: open });
    beforeEach(() => makeEntry('nopmc', {}, 'draft', { doi: DOI, pmid: '', pmcid: '' }));

    it('looks the PMCID up once, for this run only', async () => {
      resolve = answer({ doi: DOI, pmid: '7', pmcid: 'PMC7' }, true);
      fullText = 'Open words of the paper';
      await run().expect(200);
      expect(asked).toEqual([`resolve ${DOI}`, 'fullText PMC7']);
      expect(seen[0]!.body).toContain('Open words of the paper');
      const entry = await entries.findOne({ shortid: 'nopmc' }).lean();
      expect(JSON.stringify(entry)).not.toContain('PMC7');
      const all = await db.model(m.REVISION_MODEL).find().lean();
      expect(JSON.stringify(all)).not.toContain('PMC7');
    });

    it('asks with the PMID when there is one', async () => {
      await makeEntry('pmid', {}, 'draft', { doi: DOI, pmid: '42', pmcid: '' });
      resolve = answer({ pmid: '42', pmcid: 'PMC7' }, true);
      fullText = 'words';
      await post({ entryId: 'pmid', useOpenFullText: 'true' }, []).expect(200);
      expect(asked).toEqual(['resolve 42', 'fullText PMC7']);
    });

    it.each<[string, () => void, number, string]>([
      [
        'nothing is found',
        () => undefined,
        422,
        'No open full text was found for this paper, please add',
      ],
      [
        'the paper is in PubMed and has no PMCID',
        () => (resolve = answer({ pmid: '7' }, false)),
        422,
        'No open full text was found for this paper, please add',
      ],
      [
        'only Crossref answered',
        () => (resolve = answer({ doi: DOI }, false)),
        422,
        'Europe PMC did not answer',
      ],
      [
        'the source is down',
        () => (resolve = () => Promise.reject(new ServiceUnavailableException('other words'))),
        503,
        'could not be fetched',
      ],
      [
        'the text is listed and does not come',
        () => (resolve = answer({ pmid: '7', pmcid: 'PMC7' }, true)),
        503,
        'could not be fetched',
      ],
    ])('says so when %s, and starts no run', async (_name, prepare, status, words) => {
      prepare();
      const res = await run().expect(status);
      expect(text(res)).toContain(words);
      expect(asked.filter((a) => a.startsWith('resolve'))).toHaveLength(1);
      expect(seen).toHaveLength(0);
      expect(await runs.countDocuments()).toBe(0);
      expect(await spent()).toBe(0);
    });

    it('does not look anything up for a PDF', async () => {
      await post({ entryId: 'nopmc' }).expect(200);
      expect(asked).toEqual([]);
    });

    it('does not look up an entry that has a PMCID', async () => {
      fullText = 'words';
      await post({ useOpenFullText: 'true' }, []).expect(200);
      expect(asked).toEqual(['fullText PMC1']);
    });
  });

  it('keeps the daily limit for each person, also when runs start together', async () => {
    for (let i = 0; i < 3; i++) await post().expect(200);
    await post().expect(429);
    expect(await runs.countDocuments()).toBe(3);
    await post(OPENAI, [PDF], KEY).expect(200);
    actor = person({ accountId: new Types.ObjectId().toHexString(), isAdmin: true });
    await post().expect(200);
  });

  it('lets one person have one run at a time', async () => {
    let release = (): void => undefined;
    respond = (res) => {
      release = () => send(res, GOOD);
    };
    const first = post().then((r) => r);
    await until(() => seen.length === 1);
    await post().expect(409);
    release();
    expect((await first).status).toBe(200);
    expect(await runs.countDocuments()).toBe(1);
  });

  it('keeps the daily budget when many people start together', async () => {
    await days.create({ _id: dayOf(new Date()), reservedUsd: 2 - 2 * MAX_RUN_USD });
    const releases: (() => void)[] = [];
    respond = (res) => releases.push(() => send(res, GOOD));
    const results = Array.from({ length: 6 }, () =>
      post()
        .set('x-test-account', new Types.ObjectId().toHexString())
        .then((r) => r.status),
    );
    const refused: number[] = [];
    results.forEach((r) => void r.then((status) => refused.push(status)));
    await until(() => releases.length === 2 && refused.length === 4);
    // Four are refused while two still hold the whole budget.
    expect(refused.every((s) => s === 429 || s === 503)).toBe(true);
    expect(refused).toContain(429);
    expect(await spent()).toBeCloseTo(2, 6);
    releases.forEach((r) => r());
    const statuses = await Promise.all(results);
    expect(statuses.filter((s) => s === 200)).toHaveLength(2);
    expect(await spent()).toBeCloseTo(2 - 2 * MAX_RUN_USD + 0.02, 6);
  });

  it('refuses when the budget is used up and writes no run', async () => {
    await days.create({ _id: dayOf(new Date()), reservedUsd: 1.9 });
    await post().expect(429);
    expect(await runs.countDocuments()).toBe(0);
    expect(await spent()).toBeCloseTo(1.9, 6);
    const res = await supertest(app.getHttpServer()).get('/api/copilot/options').expect(200);
    const body = res.body as { builtins: { available: boolean; reason: string }[] };
    expect(body.builtins[0]!.available).toBe(false);
    expect(body.builtins[0]!.reason).toContain('budget');
  });

  it('gives everything back when the service is busy or away', async () => {
    respond = (res) => {
      res.writeHead(503);
      res.end(JSON.stringify({ detail: 'Copilot is busy, please try again in a few minutes.' }));
    };
    const res = await post().expect(503);
    expect(text(res)).toContain('busy');
    expect(await spent()).toBeCloseTo(0, 6);
    expect(await runs.countDocuments()).toBe(0);
  });

  it('keeps the reservation when the stream breaks, and says so', async () => {
    respond = (res) => {
      res.writeHead(200);
      res.write(`${JSON.stringify(started)}\n`);
      setTimeout(() => res.destroy(), 50);
    };
    const out = events(await post().expect(200));
    expect(out.at(-1)).toMatchObject({ type: 'error', code: 'internal', fatal: true });
    expect(await spent()).toBeCloseTo(MAX_RUN_USD, 6);
    expect((await runs.findOne().lean())!.state).toBe('failed');
  });

  it('corrects the cost after a fatal error', async () => {
    respond = (res) =>
      send(res, [started, usage, { type: 'error', code: 'not_ml', message: 'm', fatal: true }]);
    await post().expect(200);
    expect(await spent()).toBeCloseTo(0.01, 6);
    expect((await runs.findOne().lean())!.state).toBe('failed');
  });

  /** Starts a run over a real connection and gives back the request once events arrive. */
  async function startAndLeave(
    leave: boolean,
    over: Record<string, string> = {},
  ): Promise<ReturnType<typeof request>> {
    const { port } = app.getHttpServer().address() as AddressInfo;
    const base = { entryId: 'mine', choice: 'default', consentVersion: CONSENT_VERSION };
    const fields = { ...base, ...over };
    const form = Object.entries(fields)
      .map(([k, v]) => `--b\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
      .join('');
    const file = `--b\r\nContent-Disposition: form-data; name="pdf"; filename="a"\r\n\r\n${PDF.toString('latin1')}\r\n--b--\r\n`;
    return new Promise((done, fail) => {
      const req = request(
        {
          port,
          host: '127.0.0.1',
          method: 'POST',
          path: '/api/copilot/runs',
          headers: { 'content-type': 'multipart/form-data; boundary=b' },
        },
        (res) => {
          res.on('error', () => undefined);
          res.once('data', () => {
            if (leave) req.destroy();
            done(req);
          });
        },
      );
      req.on('error', (err) => (leave ? undefined : fail(err)));
      req.end(Buffer.from(form + file, 'latin1'));
    });
  }
  const line = (event: object): string => `${JSON.stringify(event)}\n`;
  async function latest(): Promise<KeptRunDto | null> {
    const res = await supertest(app.getHttpServer())
      .get('/api/copilot/runs/latest?entryId=mine')
      .expect(200);
    return (res.body as LatestRunDto).run;
  }

  it('keeps the warnings and what the final check found', async () => {
    const warning = {
      type: 'warning',
      code: 'hidden_instructions',
      message: 'm',
      document: 0,
      page: 2,
    };
    const review = {
      type: 'review',
      kind: 'contradiction',
      paths: ['dataset/splits', 'evaluation/method'],
      reason: 'r',
      changed: false,
    };
    respond = (res) =>
      send(res, [
        started,
        ...Array.from({ length: 50 }, () => warning),
        answer,
        review,
        ...GOOD.slice(2),
      ]);
    await post().expect(200);
    const run = (await runs.findOne().lean())!;
    expect(run.warnings).toHaveLength(30);
    expect(run.warnings![0]).toEqual({ code: 'hidden_instructions', document: 0, page: 2 });
    const read = (await latest())!;
    expect(read.warnings).toHaveLength(1);
    expect(read.warnings[0]!.pages).toEqual([2]);
    const { type, ...found } = review;
    expect(type).toBe('review');
    expect(read.reviews).toEqual([found]);
  });

  it('finishes the run and keeps the answers when the reader closes the page', async () => {
    let finish: () => void = () => undefined;
    respond = (res) => {
      res.writeHead(200);
      res.write(line(started));
      finish = () => res.end(GOOD.slice(1).map(line).join(''));
    };
    await startAndLeave(true);
    expect(await latest()).toMatchObject({ state: 'running', answers: [] });
    await new Promise((r) => setTimeout(r, 100));
    finish();
    await until(async () => (await runs.findOne().lean())?.state === 'done');
    const run = (await latest())!;
    const { type, ...sent } = GOOD.find((e) => e.type === 'answer') as Record<string, unknown>;
    expect(type).toBe('answer');
    expect(run.answers).toHaveLength(1);
    expect(run.answers![0]).toMatchObject(sent);
    const answer = { ...run.answers![0], runId: run.runId } as unknown as DraftedAnswer;
    const proof = run.answers![0]!.proof as string;
    expect(checkAnswer(config.signingKey, answer, proof)).not.toBeNull();
    expect(new Date(run.expiresAt!).getTime()).toBeGreaterThan(Date.now());
    expect(await spent()).toBeCloseTo(0.01, 6);
    await until(() => leftovers().length === 0);
  });

  it('stops when the person cancels, and keeps the answers that arrived', async () => {
    const answer = GOOD.find((e) => e.type === 'answer')!;
    respond = (res) => {
      res.writeHead(200);
      res.write(line(started) + line(answer));
    };
    const req = await startAndLeave(false);
    await until(async () => (await latest())?.answers?.length === 1);
    await supertest(app.getHttpServer()).post('/api/copilot/runs/cancel').expect(204);
    await until(() => closed === 1);
    await until(async () => (await runs.findOne().lean())?.state === 'cancelled');
    expect((await latest())!.answers).toHaveLength(1);
    expect(await spent()).toBeCloseTo(MAX_RUN_USD, 6);
    await until(() => leftovers().length === 0);
    req.destroy();
  });

  it('shows kept answers only to the person who ran Copilot on an entry they may edit', async () => {
    await post().expect(200);
    expect((await latest())!.answers).toHaveLength(1);
    await runs.updateMany({}, { $set: { accountId: new Types.ObjectId() } });
    expect(await latest()).toBeNull();
    for (const id of ['nothing', '%7B%24ne%3A1%7D'])
      expect(
        (await supertest(app.getHttpServer()).get(`/api/copilot/runs/latest?entryId=${id}`)).status,
      ).toBeGreaterThanOrEqual(400);
  });

  describe('a details run', () => {
    const detail = (over: object): object => ({
      type: 'detail',
      path: 'optimization/parameters',
      key: 'count',
      value: 1250,
      quote: 'The model has 1,250 parameters',
      page: 2,
      document: 0,
      quoteVerified: true,
      ...over,
    });
    const DETAILS = [
      detail({}),
      detail({ path: 'model/availability', key: 'links', value: ['https://example.org/x'] }),
      detail({ path: 'dataset/splits', key: 'validationUsed', value: 'no', quoteVerified: false }),
    ];
    const RUN = [started, ...DETAILS, usage, { type: 'done', answers: 3 }];
    beforeEach(() => {
      respond = (res) => send(res, RUN);
    });

    it('asks for the task, proves each detail and keeps them', async () => {
      const out = events(await post({ task: 'details' }).expect(200));
      expect(seen[0]!.body).toContain('"task":"details"');
      expect(seen[0]!.body).toContain(PDF.toString('latin1'));
      const sent = out.filter((e) => e.type === 'detail');
      expect(sent.map(({ proof, ...rest }) => (expect(proof).toBeTruthy(), rest))).toEqual(DETAILS);
      const run = (await latest())!;
      expect(run).toMatchObject({ task: 'details', state: 'done' });
      expect(run.answers).toBeUndefined();
      expect(run.details).toHaveLength(3);
      expect(run.details).toEqual(
        sent.map(({ type, ...rest }) => (expect(type).toBe('detail'), rest)),
      );
      for (const [i, verified] of [true, true, false].entries()) {
        const kept = { ...run.details![i], runId: run.runId } as unknown as DraftedDetail;
        const proof = run.details![i]!.proof as string;
        expect(checkDetail(config.signingKey, kept, proof)).toEqual({ quoteVerified: verified });
        for (const change of [{ value: 'other' }, { key: 'other' }, { page: 9 }, { quote: 'x' }])
          expect(checkDetail(config.signingKey, { ...kept, ...change }, proof)).toBeNull();
      }
      expect(await runs.findOne().lean()).toMatchObject({ task: 'details', state: 'done' });
      expect(await spent()).toBeCloseTo(0.01, 6);
      await until(() => leftovers().length === 0);
    });

    it('works from open full text', async () => {
      fullText = 'Open words of the paper';
      await post({ task: 'details', useOpenFullText: 'true' }, []).expect(200);
      expect(seen[0]!.body).toContain('Open words of the paper');
    });

    it('passes on no answer, no unknown detail and no key', async () => {
      respond = (res) =>
        send(res, [
          started,
          answer,
          detail({ key: 'role', value: 'admin' }),
          detail({ value: '1250' }),
          detail({ path: 'model/output', key: 'target', value: `see ${KEY}` }),
          { type: 'done', answers: 0 },
        ]);
      const res = await post({ ...OPENAI, task: 'details' }, [PDF], KEY).expect(200);
      expect(events(res).map((e) => e.type)).toEqual(['started', 'done']);
      expect((await latest())!.details).toEqual([]);
      const stored = JSON.stringify([
        await runs.find().lean(),
        await db.model(m.COPILOT_ANSWERS_MODEL).find().lean(),
      ]);
      for (const place of [stored, text(res), ...logged]) expect(place).not.toContain(KEY);
    });

    it('an answers run passes on no detail', async () => {
      const out = events(await post().expect(200));
      expect(out.map((e) => e.type)).toEqual(['started', 'usage', 'done']);
      expect(seen[0]!.body).toContain('"task":"answers"');
    });

    it('counts as one of the runs of the day', async () => {
      const left = async (): Promise<number> => {
        const res = await supertest(app.getHttpServer()).get('/api/copilot/options').expect(200);
        return (res.body as { builtins: { runsLeftToday: number }[] }).builtins[0]!.runsLeftToday;
      };
      respond = (res) => send(res, GOOD);
      await post().expect(200);
      expect(await left()).toBe(2);
      respond = (res) => send(res, RUN);
      await post({ task: 'details' }).expect(200);
      expect(await left()).toBe(1);
      await post({ task: 'details' }).expect(200);
      expect(await left()).toBe(0);
      await post({ task: 'details' }).expect(429);
    });

    it('is reserved against the daily budget', async () => {
      await days.create({ _id: dayOf(new Date()), reservedUsd: 1.9 });
      await post({ task: 'details' }).expect(429);
      expect(seen).toHaveLength(0);
    });

    it('the newest run is shown, whichever task it was', async () => {
      await post({ task: 'details' }).expect(200);
      respond = (res) => send(res, GOOD);
      await post().expect(200);
      const run = (await latest())!;
      expect(run).toMatchObject({ task: 'answers' });
      expect(run.answers).toHaveLength(1);
      expect(run.details).toBeUndefined();
    });

    it('a run from before details existed is an answers run', async () => {
      respond = (res) => send(res, GOOD);
      await post().expect(200);
      await runs.updateMany({}, { $unset: { task: 1 } });
      expect(await latest()).toMatchObject({
        task: 'answers',
        answers: [{ path: 'dataset/splits' }],
      });
    });

    it.each(['everything', 'Details', 'answers,details'])('refuses the task %p', async (task) => {
      await post({ task }).expect(400);
      expect(seen).toHaveLength(0);
    });

    it.each<[string, Actor | null, number]>([
      ['nobody', null, 401],
      ['an API token', person({ viaToken: true }), 403],
      ['a stranger', person({ accountId: new Types.ObjectId().toHexString() }), 404],
    ])('refuses %s', async (_name, who, status) => {
      actor = who;
      await post({ task: 'details' }).expect(status);
      expect(seen).toHaveLength(0);
    });

    it('goes on when the page is closed', async () => {
      let finish: () => void = () => undefined;
      respond = (res) => {
        res.writeHead(200);
        res.write(line(started));
        finish = () => res.end(RUN.slice(1).map(line).join(''));
      };
      await startAndLeave(true, { task: 'details' });
      expect(await latest()).toMatchObject({ state: 'running', task: 'details', details: [] });
      finish();
      await until(async () => (await latest())?.state === 'done');
      expect((await latest())!.details).toHaveLength(3);
    });
  });

  it('removes the folder when an upload is broken off', async () => {
    const { port } = app.getHttpServer().address() as AddressInfo;
    const req = request({
      port,
      host: '127.0.0.1',
      method: 'POST',
      path: '/api/copilot/runs',
      headers: { 'content-type': 'multipart/form-data; boundary=b', 'content-length': 9_000_000 },
    });
    req.on('error', () => undefined);
    req.write('--b\r\nContent-Disposition: form-data; name="pdf"; filename="a"\r\n\r\n%PDF-1.4');
    req.write(Buffer.alloc(500_000));
    await until(() => leftovers().length === 1);
    req.destroy();
    await until(() => leftovers().length === 0);
    await post().expect(200); // The person is not left locked out.
  });

  it('writes nothing to the entry', async () => {
    const before = await Promise.all([
      entries.findOne().lean(),
      db.model(m.REVISION_MODEL).findOne().lean(),
    ]);
    await post().expect(200);
    const after = await Promise.all([
      entries.findOne().lean(),
      db.model(m.REVISION_MODEL).findOne().lean(),
    ]);
    expect(after).toEqual(before);
  });

  describe('two built-in models', () => {
    const get = () => supertest(app.getHttpServer()).get('/api/copilot/options');
    const both = (): void => {
      health = {
        ...health,
        defaults: [
          { id: 'deepseek', model: 'deepseek-flash', pipeline: '2', available: true },
          {
            id: 'ai4eosc',
            model: 'mistral-small',
            embedModel: 'qwen-embed',
            pipeline: '3',
            available: true,
          },
        ],
      };
    };
    const left = async (): Promise<number[]> => {
      const res = await get().expect(200);
      return (res.body as CopilotOptionsDto).builtins.map((b) => b.runsLeftToday);
    };

    it('runs AI4EOSC with its own model and no spending', async () => {
      both();
      await post({ choice: 'ai4eosc' }).expect(200);
      expect(seen[0]!.body).toContain('"provider":"default:ai4eosc"');
      expect(await runs.findOne().lean()).toMatchObject({
        provider: 'ai4eosc',
        model: 'mistral-small',
        ownKey: false,
      });
      expect(await spent()).toBe(0);
    });

    it('names DeepSeek, whether the page says deepseek or default', async () => {
      both();
      await post({ choice: 'deepseek' }).expect(200);
      await post().expect(200);
      for (const call of seen) expect(call.body).toContain('"provider":"default:deepseek"');
    });

    it('counts the runs of each model apart', async () => {
      both();
      for (let i = 0; i < 3; i++) await post({ choice: 'ai4eosc' }).expect(200);
      expect(await left()).toEqual([3, 0]);
      const res = await post({ choice: 'ai4eosc' }).expect(429);
      expect(text(res)).toContain('AI4EOSC');
      await post({ choice: 'deepseek' }).expect(200);
      expect(await left()).toEqual([2, 0]);
    });

    it('keeps AI4EOSC open when the budget is used up', async () => {
      both();
      await days.create({ _id: dayOf(new Date()), reservedUsd: 1.9 });
      const res = await get().expect(200);
      const [deepseek, ai4eosc] = (res.body as CopilotOptionsDto).builtins;
      expect(deepseek).toMatchObject({ available: false });
      expect(ai4eosc).toMatchObject({ available: true });
      await post({ choice: 'deepseek' }).expect(429);
      await post({ choice: 'ai4eosc' }).expect(200);
      expect(await spent()).toBeCloseTo(1.9, 6);
    });

    it('refuses AI4EOSC when the service has it off', async () => {
      both();
      (health.defaults as { available: boolean }[])[1]!.available = false;
      await post({ choice: 'ai4eosc' }).expect(503);
      expect(seen).toHaveLength(0);
      expect(await runs.countDocuments()).toBe(0);
    });

    it('takes no model or address with a built-in model', async () => {
      both();
      await post({ choice: 'ai4eosc', model: 'other' }).expect(400);
      expect(seen).toHaveLength(0);
    });
  });

  describe('options', () => {
    const get = () => supertest(app.getHttpServer()).get('/api/copilot/options');
    it('lists the choices', async () => {
      await post().expect(200);
      const res = await get().expect(200);
      expect(res.body).toMatchObject({
        builtins: [
          {
            id: 'deepseek',
            provider: 'DeepSeek',
            model: 'deepseek-flash',
            country: 'China',
            consentVersion: CONSENT_VERSION,
            runsLeftToday: 2,
            runsPerDay: 3,
            available: true,
          },
          // A service that names only one model has no AI4EOSC.
          {
            id: 'ai4eosc',
            provider: 'AI4EOSC',
            country: 'Spain',
            runsLeftToday: 3,
            available: false,
          },
        ],
        maxPdfMb: 20,
      });
      const body = res.body as CopilotOptionsDto;
      const { presets, customHosts, disclosure } = body.ownModel;
      expect(presets.map((o) => o.id)).toEqual(OWN_KEY_PRESETS.map((p) => p.id));
      for (const preset of presets) expect(preset.baseUrl).toMatch(/^https:/);
      expect(customHosts).toBe(true);
      expect(disclosure.join(' ')).toContain('host of the address you give');
      for (const builtin of body.builtins) expect(builtin.disclosure.length).toBeGreaterThan(5);
      expect(body.builtins[1]!.disclosure.join(' ')).toContain('IFCA-CSIC');
      expect(JSON.stringify(res.body)).not.toContain(SHARED);
      expect(JSON.stringify(res.body)).not.toContain(RELAY);
    });

    it.each<[string, () => void]>([
      ['there is no key for tickets', () => (config.copilot.relayKey = undefined)],
      ['the relay is away', () => (health = { ...health, relayAvailable: false })],
      ['Copilot says nothing of a relay', () => delete health.relayAvailable],
      ['Copilot is away', () => (health = {})],
    ])('offers no other hosts when %s', async (_name, prepare) => {
      prepare();
      const res = await get().expect(200);
      expect((res.body as CopilotOptionsDto).ownModel).toMatchObject({ customHosts: false });
      const run = await post(CUSTOM, [PDF], KEY).expect(503);
      expect(text(run)).not.toContain(KEY);
      expect(seen).toHaveLength(0);
      expect(await runs.countDocuments()).toBe(0);
    });

    it('still lets a known company be used without the relay', async () => {
      config.copilot.relayKey = undefined;
      health = { ...health, relayAvailable: false };
      await post(OPENAI, [PDF], KEY).expect(200);
      expect(seen[0]!.body).not.toContain('ticket');
    });

    it('says why the default is off', async () => {
      health = { ...health, defaultAvailable: false };
      const res = await get().expect(200);
      expect((res.body as { builtins: { available: boolean }[] }).builtins[0]!.available).toBe(
        false,
      );
      await post().expect(503);
    });

    it('refuses a choice it does not know', async () => {
      await post({ choice: 'mistral' }).expect(400);
      expect(seen).toHaveLength(0);
    });

    it('needs a signed-in person', async () => {
      actor = null;
      await get().expect(401);
      actor = person({ viaToken: true });
      await get().expect(403);
    });
  });
});
