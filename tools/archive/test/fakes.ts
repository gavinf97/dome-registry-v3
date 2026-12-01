import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DOME_FIELDS, DOME_SECTIONS } from '../../../registry-ws/src/scoring/fields';
import type { Site } from '../zenodo';

export const CONCEPT = '18301460';
export const TOKEN = 'invented-token-for-tests-0123456789';

const open: Server[] = [];
const dirs: string[] = [];

export function cleanUp(): void {
  for (const server of open.splice(0)) server.closeAllConnections(), server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'registry-archive-'));
  dirs.push(dir);
  return dir;
}

type Handler = (req: IncomingMessage, res: ServerResponse, body: Buffer) => void;

async function listen(handler: Handler): Promise<string> {
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (part: Buffer) => parts.push(part));
    req.on('end', () => handler(req, res, Buffer.concat(parts)));
  });
  open.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function reply(res: ServerResponse, status: number, body?: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

/** An invented entry, in the forms the three public routes give it. */
export interface FakeEntry {
  summary: Record<string, unknown> & { id: string };
  document: Record<string, unknown>;
  details: Record<string, unknown>;
}

export function fakeEntry(n: number, over: Record<string, unknown> = {}): FakeEntry {
  const id = `entry${String(n).padStart(5, '0')}`;
  const publication = {
    title: `Method ${n}`,
    authors: 'Example A, Example B',
    journal: 'Example Journal',
    year: '2024',
    doi: `10.1000/example.${n}`,
    pmid: '',
    pmcid: '',
    tags: ['protein'],
    done: 5,
    skip: 2,
  };
  const sections = Object.fromEntries(
    DOME_SECTIONS.map((s) => [
      s,
      {
        ...Object.fromEntries(DOME_FIELDS[s].map((f) => [f, `Answer to ${s} ${f}`])),
        done: DOME_FIELDS[s].length,
        skip: 0,
      },
    ]),
  );
  return {
    summary: {
      id,
      title: publication.title,
      version: 1,
      authorship: n % 2 ? 'ai' : 'human',
      isAiGenerated: null,
      journalRef: { id: 'j1', name: 'Example Journal' },
      publishedAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
      ...over,
    },
    document: {
      'x-dome-schema-version': '1.0.0',
      _id: { $oid: '65a000000000000000000001' },
      uuid: 'a1b2c3d4-e5f6-4890-abcd-ef1234567890',
      shortid: id,
      update: 0,
      score: 21,
      reviewState: 'published',
      public: true,
      isAiGenerated: null,
      tags: ['protein'],
      created: { $date: '2025-01-02T03:04:05.000Z' },
      updated: { $date: '2026-01-02T03:04:05.000Z' },
      publication,
      ...sections,
    },
    details: { entry: id, version: 1, detailsVersion: '0.1.0', details: {} },
  };
}

export class FakeRegistry {
  origin = '';
  database = 'dome_observatory_test_registry';
  calls: string[] = [];
  headers: IncomingMessage['headers'][] = [];
  /** Runs before each call, to break something at the right moment. Return true when it answered. */
  hook: (path: string, res: ServerResponse) => boolean | void = () => undefined;

  constructor(public entries: FakeEntry[]) {}

  async start(): Promise<this> {
    this.origin = await listen((req, res) => {
      const url = new URL(req.url!, 'http://x');
      this.calls.push(`${req.method} ${req.url}`);
      this.headers.push(req.headers);
      if (this.hook(req.url!, res)) return;
      if (url.pathname === '/api/health/ready')
        return reply(res, 200, { status: 'ready', database: this.database, schemaVersion: '1.0.0' });
      if (url.pathname === '/api/entries') {
        const skip = Number(url.searchParams.get('skip'));
        const items = this.entries.slice(skip, skip + 100).map((e) => e.summary);
        return reply(res, 200, { items, total: this.entries.length, skip, limit: 100 });
      }
      const [, id, kind] = /^\/api\/entries\/([^/]+)\/(schema|details)\.json$/.exec(url.pathname) ?? [];
      const entry = this.entries.find((e) => e.summary.id === id);
      if (!entry) return reply(res, 404, { message: 'Not found' });
      reply(res, 200, kind === 'schema' ? entry.document : entry.details);
    });
    return this;
  }
}

interface FakeFile {
  id: string;
  name: string;
  bytes: Buffer;
}

interface FakeVersion {
  id: string;
  concept: string;
  submitted: boolean;
  state: string;
  created: string;
  metadata: Record<string, unknown>;
  files: FakeFile[];
}

const md5 = (bytes: Buffer) => createHash('md5').update(bytes).digest('hex');
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

/** Enough of Zenodo to make, fill, discard and publish a version. */
export class FakeZenodo {
  origin = '';
  versions: FakeVersion[] = [];
  calls: { method: string; path: string; auth: string | undefined }[] = [];
  hook: (call: string, res: ServerResponse, req: IncomingMessage) => boolean | void = () =>
    undefined;
  /** Changes the stored file, so that its checksum is wrong. */
  spoilUpload = false;
  private next = 900;

  get site(): Site {
    return { kind: 'live', origin: this.origin, concept: CONCEPT };
  }

  get written(): string[] {
    return this.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
  }

  add(over: Partial<FakeVersion> = {}): FakeVersion {
    const version: FakeVersion = {
      id: String(this.next++),
      concept: CONCEPT,
      submitted: true,
      state: 'done',
      created: ago(86_400_000),
      metadata: {
        title: 'DOME Registry Download',
        creators: [{ name: 'Example, Ann', affiliation: null, orcid: null }],
        upload_type: 'dataset',
        access_right: 'open',
        license: 'cc-by-4.0',
        version: '2026.01.19',
        publication_date: '2026-01-19',
        doi: '10.5281/zenodo.900',
        prereserve_doi: { doi: 'x' },
      },
      files: [],
      ...over,
    };
    this.versions.push(version);
    return version;
  }

  addOld(): FakeVersion {
    const meta = Buffer.from(JSON.stringify({ total_records: 2 }));
    return this.add({
      files: [
        { id: 'f1', name: 'DOME_Registry_Download_20260119.json', bytes: Buffer.from('[1,2]') },
        { id: 'f2', name: 'DOME_Registry_Metadata_20260119.json', bytes: meta },
      ],
    });
  }

  get(id: string): FakeVersion | undefined {
    return this.versions.find((v) => v.id === id);
  }

  newest(): FakeVersion {
    return this.versions.filter((v) => v.submitted && v.concept === CONCEPT).at(-1)!;
  }

  private record(v: FakeVersion) {
    return {
      id: Number(v.id),
      conceptrecid: v.concept,
      doi: `10.5281/zenodo.${v.id}`,
      conceptdoi: `10.5281/zenodo.${v.concept}`,
      metadata: { ...v.metadata, relations: { version: [{ is_last: v === this.newest() }] } },
      files: v.files.map((f) => ({
        key: f.name,
        size: f.bytes.length,
        checksum: `md5:${md5(f.bytes)}`,
      })),
    };
  }

  private deposition(v: FakeVersion) {
    const base = `${this.origin}/api/deposit/depositions`;
    const draft = this.versions.find((d) => !d.submitted && d.concept === v.concept);
    return {
      id: Number(v.id),
      conceptrecid: v.concept,
      submitted: v.submitted,
      state: v.state,
      created: v.created,
      metadata: v.metadata,
      links: {
        bucket: `${this.origin}/api/files/bucket-${v.id}`,
        latest_draft: `${base}/${draft?.id ?? v.id}`,
      },
    };
  }

  private route(req: IncomingMessage, res: ServerResponse, body: Buffer): void {
    const url = new URL(req.url!, 'http://x');
    const call = `${req.method} ${url.pathname}`;
    const match = (pattern: RegExp) => pattern.exec(call)?.slice(1) as string[] | undefined;
    let m: string[] | undefined;

    if (call === `GET /api/records/${CONCEPT}`) {
      res.writeHead(302, { location: `${this.origin}/api/records/${this.newest().id}` });
      return void res.end();
    }
    if ((m = match(/^GET \/api\/records\/(\d+)$/))) {
      const v = this.get(m[0]!);
      return v?.submitted ? reply(res, 200, this.record(v)) : reply(res, 404, {});
    }
    if ((m = match(/^GET \/api\/records\/(\d+)\/files\/([^/]+)\/content$/))) {
      const file = this.get(m[0]!)?.files.find((f) => f.name === m![1]);
      if (!file) return reply(res, 404, {});
      return void res.end(file.bytes);
    }
    if (req.headers.authorization !== `Bearer ${TOKEN}`)
      return reply(res, 401, { message: 'No token' });
    if (call === 'GET /api/deposit/depositions')
      return reply(res, 200, this.versions.map((v) => this.deposition(v)));
    if ((m = match(/^POST \/api\/deposit\/depositions\/(\d+)\/actions\/newversion$/))) {
      const from = this.get(m[0]!)!;
      // As on Zenodo, an open draft is given back instead of a second one.
      if (!this.versions.some((v) => !v.submitted && v.concept === from.concept))
        this.add({
          ...from,
          id: String(this.next++),
          submitted: false,
          state: 'unsubmitted',
          created: ago(0),
          metadata: { ...from.metadata },
          files: from.files.map((f) => ({ ...f })),
        });
      return reply(res, 201, this.deposition(from));
    }
    if ((m = match(/^POST \/api\/deposit\/depositions\/(\d+)\/actions\/publish$/))) {
      const v = this.get(m[0]!)!;
      v.submitted = true;
      v.state = 'done';
      return reply(res, 202, this.deposition(v));
    }
    if ((m = match(/^GET \/api\/deposit\/depositions\/(\d+)\/files$/)))
      return reply(
        res,
        200,
        this.get(m[0]!)!.files.map((f) => ({
          id: f.id,
          filename: f.name,
          filesize: f.bytes.length,
          checksum: md5(f.bytes),
        })),
      );
    if ((m = match(/^DELETE \/api\/deposit\/depositions\/(\d+)\/files\/([^/]+)$/))) {
      const v = this.get(m[0]!)!;
      v.files = v.files.filter((f) => f.id !== m![1]);
      return reply(res, 204);
    }
    if ((m = match(/^PUT \/api\/files\/bucket-(\d+)\/([^/]+)$/))) {
      const bytes = this.spoilUpload ? Buffer.concat([body, Buffer.from('x')]) : body;
      const v = this.get(m[0]!)!;
      v.files.push({ id: `u${v.files.length}`, name: m[1]!, bytes });
      return reply(res, 201, { key: m[1], checksum: `md5:${md5(bytes)}` });
    }
    if ((m = match(/^(GET|PUT|DELETE) \/api\/deposit\/depositions\/(\d+)$/))) {
      const v = this.get(m[1]!);
      if (!v) return reply(res, 404, { message: 'Not found' });
      if (m[0] === 'DELETE') {
        this.versions = this.versions.filter((other) => other !== v);
        return reply(res, 204);
      }
      if (m[0] === 'PUT')
        v.metadata = (JSON.parse(body.toString()) as { metadata: Record<string, unknown> }).metadata;
      return reply(res, 200, this.deposition(v));
    }
    reply(res, 404, { message: 'Not found' });
  }

  async start(): Promise<this> {
    this.origin = await listen((req, res, body) => {
      const path = req.url!;
      this.calls.push({ method: req.method!, path, auth: req.headers.authorization });
      if (this.hook(`${req.method} ${path}`, res, req)) return;
      this.route(req, res, body);
    });
    return this;
  }
}

export function collector() {
  const lines: string[] = [];
  return { lines, print: (line: string) => void lines.push(line), all: () => lines.join('\n') };
}
