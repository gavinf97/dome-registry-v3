import { Global, Module, Type } from '@nestjs/common';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { NextFunction, Response } from 'express';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import { AuditModule } from '../../audit/audit.module';
import { APP_CONFIG, AppConfig } from '../../config/configuration';
import { CONNECTION_OPTIONS, MODELS } from '../../database/database.module';
import {
  ACCOUNT_MODEL,
  AUDIT_MODEL,
  AuditEvent,
  Entry,
  ENTRY_MODEL,
  Revision,
  REVISION_MODEL,
} from '../../models';
import type { Actor } from '../../permissions/permissions';
import { ActorRequest, Alerts, IdentifierResolver, JournalDirectory, People } from '../../seams';
import { setupApp } from '../../setup';
import { clearTestDb, openTestDb, TEST_DB, TEST_URI } from '../../testing/db';
import { Observatory } from '../../resolve/observatory';
import { EntriesModule } from '../entries.module';
import { EntryStore } from '../entry-store';
import { EntryWriter } from '../entry-writer';
import { FakeAlerts, FakeJournals, FakePeople, FakeResolver, found, J1, J2 } from './fakes';

const config = {
  publicOrigin: 'https://registry.example.org',
  signingKey: 'k'.repeat(64),
  mongo: { maxTimeMs: 5000 },
} as AppConfig;

const id = (): string => new Types.ObjectId().toHexString();
const person = (over: Partial<Actor> = {}): Actor => ({
  accountId: id(),
  isAdmin: false,
  curatorOf: [],
  ...over,
});

/** Every kind of caller, each with its own account. */
export function makeActors() {
  const owner = person();
  return {
    owner,
    ownerToken: { ...owner, viaToken: true },
    curator: person({ curatorOf: [J1.id] }),
    otherCurator: person({ curatorOf: [J2.id] }),
    admin: person({ isAdmin: true }),
    stranger: person(),
    suspended: { ...owner, suspended: true },
  };
}
export type ActorName = keyof ReturnType<typeof makeActors>;

export const DOI = '10.1000/example.1';
export const OTHER_DOI = '10.1000/example.2';

export class Harness {
  readonly resolver = new FakeResolver();
  readonly journals = new FakeJournals();
  readonly people = new FakePeople();
  readonly alerts = new FakeAlerts();
  /** Knows no paper unless a test says otherwise. */
  readonly observatory = { find: jest.fn().mockResolvedValue(null) };
  readonly actors = makeActors();
  app!: NestExpressApplication;
  db!: Connection;

  static async start(modules: Type[] = []): Promise<Harness> {
    const h = new Harness();
    h.db = await openTestDb();
    await clearTestDb(h.db);
    h.resolver.papers.set(DOI, found({ doi: DOI }));
    h.resolver.papers.set(OTHER_DOI, found({ doi: OTHER_DOI, journalId: J2.id }));
    h.app = await h.buildApp(modules);
    await h.db.model(ACCOUNT_MODEL).create(
      Object.values(h.actors)
        .filter((a) => !a.viaToken && !a.suspended)
        .map((a) => ({
          _id: a.accountId,
          displayName: 'Example Person',
          identities: [],
          createdAt: new Date(),
        })),
    );
    return h;
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.db.close();
  }

  get writer(): EntryWriter {
    return this.app.get(EntryWriter);
  }
  get store(): EntryStore {
    return this.app.get(EntryStore);
  }
  get entries(): Model<Entry> {
    return this.app.get(getModelToken(ENTRY_MODEL));
  }
  get revisions(): Model<Revision> {
    return this.app.get(getModelToken(REVISION_MODEL));
  }
  get events(): Model<AuditEvent> {
    return this.app.get(getModelToken(AUDIT_MODEL));
  }

  /** A request as one of the actors, or as nobody. */
  as(actor: ActorName | null) {
    const agent = request(this.app.getHttpServer());
    const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string) => {
      const req = agent[method](`/api${path}`);
      return actor ? req.set('x-test-actor', JSON.stringify(this.actors[actor])) : req;
    };
    return {
      get: (path: string) => call('get', path),
      post: (path: string, body: object = {}) => call('post', path).send(body),
      patch: (path: string, body: object = {}) => call('patch', path).send(body),
      delete: (path: string, body: object = {}) => call('delete', path).send(body),
    };
  }

  async entry(shortid: string): Promise<Entry> {
    const entry = await this.entries.findOne({ shortid }).lean<Entry>();
    if (!entry) throw new Error('No such entry');
    return entry;
  }

  async actions(shortid: string): Promise<string[]> {
    const { _id } = await this.entry(shortid);
    const events = await this.events.find({ stream: String(_id) }).sort({ seq: 1 });
    return events.map((e) => e.action);
  }

  /** An owner's draft, ready to send. */
  async draft(doi = DOI): Promise<{ id: string; rev: number }> {
    const made = await this.writer.create(this.actors.owner, { identifier: doi });
    const saved = await this.writer.save(this.actors.owner, made.id, {
      rev: made.rev,
      answers: [{ path: 'dataset/provenance', value: 'UniProt, release 2024_01' }],
    });
    return { id: saved.id, rev: saved.rev };
  }

  async submitted(doi = DOI): Promise<{ id: string; rev: number }> {
    const { id, rev } = await this.draft(doi);
    const sent = await this.writer.submit(this.actors.owner, id, { rev });
    return { id, rev: sent.rev };
  }

  async published(doi = DOI): Promise<string> {
    const { id, rev } = await this.submitted(doi);
    await this.writer.publish(this.actors.curator, id, { rev });
    return id;
  }

  /** Publishes another version with one more answer. */
  async nextVersion(shortid: string, value: string): Promise<void> {
    const { owner, curator } = this.actors;
    const { publishedVersions } = await this.entry(shortid);
    const saved = await this.writer.save(owner, shortid, {
      rev: publishedVersions,
      answers: [{ path: 'dataset/splits', value }],
    });
    const sent = await this.writer.submit(owner, shortid, { rev: saved.rev, changeNote: value });
    await this.writer.publish(curator, shortid, { rev: sent.rev });
  }

  private async buildApp(modules: Type[]): Promise<NestExpressApplication> {
    const seams = [
      { provide: APP_CONFIG, useValue: config },
      { provide: IdentifierResolver, useValue: this.resolver },
      { provide: JournalDirectory, useValue: this.journals },
      { provide: People, useValue: this.people },
      { provide: Alerts, useValue: this.alerts },
      { provide: Observatory, useValue: this.observatory },
    ];
    @Global()
    @Module({
      imports: [
        MongooseModule.forRoot(TEST_URI, { dbName: TEST_DB, ...CONNECTION_OPTIONS }),
        MongooseModule.forFeature(MODELS),
      ],
      providers: seams,
      exports: [MongooseModule, ...seams.map((s) => s.provide)],
    })
    class TestSeams {}

    const module = await Test.createTestingModule({
      imports: [TestSeams, AuditModule, EntriesModule, ...modules],
    }).compile();
    const app = module.createNestApplication<NestExpressApplication>({ logger: false });
    app.use((req: ActorRequest, _res: Response, next: NextFunction) => {
      const header = req.headers['x-test-actor'];
      req.actor = typeof header === 'string' ? (JSON.parse(header) as Actor) : null;
      next();
    });
    setupApp(app);
    await app.init();
    return app;
  }
}
