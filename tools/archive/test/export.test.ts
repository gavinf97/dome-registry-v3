import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { CSV_COLUMNS, csvCell } from '../csv';
import { runExport } from '../export';
import type { ExportOptions } from '../export';
import { difference, loadExport, parseManifest } from '../manifest';
import { registryOrigin, zenodoOrigin } from '../net';
import { canonical, contentHash, md5 } from '../records';
import { cleanUp, collector, fakeEntry, FakeRegistry, tempDir } from './fakes';

afterEach(cleanUp);

const entries = (n: number) => Array.from({ length: n }, (_, i) => fakeEntry(i + 1));

async function run(registry: FakeRegistry, over: Partial<ExportOptions> = {}) {
  const out = collector();
  const root = over.root ?? tempDir();
  const dir = await runExport({
    origin: registry.origin,
    perSecond: 5000,
    retryMs: 1,
    print: out.print,
    root,
    now: new Date('2026-12-01T10:00:00Z'),
    ...over,
  });
  return { dir, root, out };
}

const body = (dir: string, end: string) =>
  readFileSync(join(dir, readdirSync(dir).find((f) => f.endsWith(end))!), 'utf8');

describe('export', () => {
  it('writes every entry once, in three forms that agree', async () => {
    const registry = await new FakeRegistry(entries(130)).start();
    const { dir } = await run(registry);
    const { manifest, files } = loadExport(dir);
    assert.deepEqual(readdirSync(dir).sort(), [
      'DOME_Registry_2026-12-01.csv',
      'DOME_Registry_2026-12-01.json',
      'DOME_Registry_2026-12-01.jsonl',
      'README.txt',
      'manifest.json',
    ]);
    assert.equal(manifest.version, '2026.12.01');
    assert.equal(manifest.origin, 'local');
    assert.deepEqual(manifest.counts, {
      entries: 130,
      flagged: 0,
      withDetails: 0,
      ai: 65,
      human: 65,
    });
    assert.equal(manifest.contentHash, contentHash(manifest.entries));
    const json = JSON.parse(body(dir, '.json')) as { metadata: unknown; entries: unknown[] };
    const lines = body(dir, '.jsonl').trim().split('\n').map((l) => JSON.parse(l) as unknown);
    assert.equal(json.entries.length, 130);
    assert.deepEqual(json.entries, lines);
    const csv = body(dir, '.csv').split('\r\n');
    assert.equal(csv.length, 132);
    assert.equal(csv[0], CSV_COLUMNS.join(','));
    assert.equal(CSV_COLUMNS.filter((c) => /^(dataset|optimization|model|evaluation)_/.test(c)).length, 21);
    for (const f of files) assert.equal(f.md5, md5(readFileSync(join(dir, f.name))));
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    assert.ok(registry.calls.every((c) => c.startsWith('GET /api/')));
    assert.ok(registry.headers.every((h) => !h.authorization && !h.cookie));
  });

  it('never writes the address of the Registry or a person into the files', async () => {
    const registry = await new FakeRegistry([
      fakeEntry(1, {
        owner: { id: 'p1', name: 'Invented Owner' },
        flag: {
          kind: 'retracted',
          at: '2026-11-01T00:00:00.000Z',
          reason: 'The paper was retracted.',
          role: 'admin',
          by: { id: 'p2', name: 'Invented Admin' },
        },
      }),
    ]).start();
    registry.entries[0]!.document.user = { $oid: '65a000000000000000000009' };
    const { dir, out } = await run(registry);
    const { manifest, files } = loadExport(dir);
    for (const f of files)
      assert.doesNotMatch(f.bytes.toString(), /Invented|127\.0\.0\.1|65a000000000000000000009/);
    assert.match(out.all(), /Left out.*: user/);
    const [record] = JSON.parse(`[${body(dir, '.jsonl').trim()}]`) as [{ flag: unknown }];
    assert.deepEqual(record.flag, {
      kind: 'retracted',
      at: '2026-11-01T00:00:00.000Z',
      reason: 'The paper was retracted.',
      role: 'admin',
    });
    assert.equal(manifest.counts.flagged, 1);
    assert.match(body(dir, '.csv'), /,retracted,The paper was retracted\.,/);
  });

  it('refuses a flag of a kind it does not know', async () => {
    const registry = await new FakeRegistry([fakeEntry(1, { flag: { kind: 'new' } })]).start();
    await assert.rejects(run(registry), /flag of a kind/);
  });

  it('gives the same content hash for another order and another day', async () => {
    const registry = await new FakeRegistry(entries(5)).start();
    const first = loadExport((await run(registry)).dir).manifest;
    registry.entries.reverse();
    for (const e of registry.entries)
      e.document = Object.fromEntries(Object.entries(e.document).reverse());
    const later = await run(registry, { now: new Date('2027-01-05T10:00:00Z') });
    const second = loadExport(later.dir).manifest;
    assert.notEqual(second.version, first.version);
    assert.equal(second.contentHash, first.contentHash);
    (registry.entries[0]!.document.dataset as Record<string, string>).splits = 'Another answer';
    const third = loadExport((await run(registry)).dir).manifest;
    assert.notEqual(third.contentHash, first.contentHash);
    assert.deepEqual(difference(first, third), {
      added: [],
      changed: [registry.entries[0]!.summary.id],
      gone: [],
    });
  });

  it('stops for an entry that does not follow the schema, and lists it when allowed', async () => {
    const registry = await new FakeRegistry(entries(3)).start();
    registry.entries[1]!.document.score = 22;
    const root = tempDir();
    await assert.rejects(run(registry, { root }), /1 entries do not follow the schema/);
    assert.deepEqual(readdirSync(root), []);
    const { dir } = await run(registry, { root, allowInvalid: true });
    assert.deepEqual(loadExport(dir).manifest.invalid, [
      { id: 'entry00002', problems: ['/score maximum'] },
    ]);
  });

  it('refuses the invented entries of a development database', async () => {
    const registry = await new FakeRegistry(entries(1)).start();
    registry.database = 'dome_registry_v3_dev';
    await assert.rejects(run(registry), /invented entries/);
    const { dir } = await run(registry, { allowSample: true });
    assert.equal(loadExport(dir).manifest.sample, true);
  });

  it('stops when the list changes while it is read', async () => {
    for (const change of [
      (r: FakeRegistry) => r.entries.push(fakeEntry(99)),
      (r: FakeRegistry) => r.entries.pop(),
      (r: FakeRegistry) =>
        (r.entries[0]!.summary.flag = { kind: 'concern', at: '', reason: 'x', role: 'admin' }),
    ]) {
      const registry = await new FakeRegistry(entries(3)).start();
      const root = tempDir();
      let done = false;
      registry.hook = (path) => {
        if (!done && path.includes('entry00003/details')) (done = true), void change(registry);
      };
      await assert.rejects(run(registry, { root }), /run it again/i);
      assert.deepEqual(readdirSync(root), []);
    }
  });

  it('stops when the list gives one entry twice, or an entry has another version', async () => {
    const twice = await new FakeRegistry([...entries(2), fakeEntry(1)]).start();
    await assert.rejects(run(twice), /says 3 entries and gave 2/);
    const moved = await new FakeRegistry(entries(2)).start();
    moved.entries[1]!.details.version = 2;
    await assert.rejects(run(moved), /changed during the export/);
    const hidden = await new FakeRegistry(entries(2)).start();
    hidden.entries[1]!.document.public = false;
    await assert.rejects(run(hidden), /changed during the export/);
  });

  it('tries again after a busy answer, and refuses a redirect', async () => {
    const registry = await new FakeRegistry(entries(1)).start();
    let busy = 2;
    registry.hook = (_, res) => {
      if (busy-- <= 0) return false;
      res.writeHead(429);
      res.end();
      return true;
    };
    await run(registry);
    const other = await new FakeRegistry(entries(1)).start();
    registry.hook = (path, res) => {
      if (!path.endsWith('schema.json')) return false;
      res.writeHead(302, { location: `${other.origin}${path}` });
      res.end();
      return true;
    };
    await assert.rejects(run(registry), /redirected, which is refused/);
    assert.equal(other.calls.length, 0);
  });

  it('keeps to the rate', async () => {
    const registry = await new FakeRegistry(entries(4)).start();
    const from = Date.now();
    await run(registry, { perSecond: 50 });
    assert.ok(Date.now() - from >= (registry.calls.length - 2) * 20);
  });

  it('refuses a file that changed after the export', async () => {
    const registry = await new FakeRegistry(entries(1)).start();
    const { dir } = await run(registry);
    writeFileSync(join(dir, 'README.txt'), 'changed');
    assert.throws(() => loadExport(dir), /README.txt changed/);
    assert.throws(() => loadExport(undefined), /no export yet/);
  });
});

describe('cells', () => {
  for (const text of ['=1+1', '+1', '-1', '@a', '\t=1', '\r=1', '  =1', '\n+1', '​=1', '＝1'])
    it(`does not let a spreadsheet run ${JSON.stringify(text)}`, () =>
      assert.equal(csvCell(text), `"'${text}"`));
  it('quotes commas, quotes and lines', () => {
    assert.equal(csvCell('a,"b"\nc'), '"a,""b""\nc"');
    assert.equal(csvCell('plain - text'), 'plain - text');
    assert.equal(csvCell(undefined), '');
    assert.equal(csvCell(3), '3');
  });
});

describe('addresses', () => {
  for (const origin of [
    'http://localhost:8180',
    'http://127.0.0.1:1',
    'https://dome-ml.org',
    'https://registry.dome-ml.org',
  ])
    it(`accepts ${origin}`, () => assert.equal(registryOrigin(origin), origin));
  for (const origin of [
    'http://registry.dome-ml.org',
    'https://example.org',
    'https://dome-ml.org.example.org',
    'https://notdome-ml.org',
    'https://registry.dome-ml.org:8443',
    'http://localhost:8180/api',
    'http://localhost:8180?x',
    'file:///etc/hosts',
    'https://zenodo.org',
    '',
    `http://${'someone:example-pass'}@localhost`,
  ])
    it(`refuses ${JSON.stringify(origin)}`, () =>
      assert.throws(() => registryOrigin(origin), /Registry/));
  it('allows Zenodo and its sandbox only', () => {
    assert.equal(zenodoOrigin('https://zenodo.org'), 'https://zenodo.org');
    for (const origin of ['http://zenodo.org', 'https://zenodo.org.example.org', 'https://a.zenodo.org'])
      assert.throws(() => zenodoOrigin(origin), /Only zenodo.org/);
  });
});

describe('hashes', () => {
  it('does not depend on the order of keys', () => {
    assert.equal(canonical({ b: [1, { d: 1, c: null }], a: 'x' }), '{"a":"x","b":[1,{"c":null,"d":1}]}');
    assert.equal(contentHash({ a: '1', b: '2' }), contentHash({ b: '2', a: '1' }));
  });
  it('does not read another manifest as its own', () => {
    for (const text of ['', '{}', '[]', '{"format":"dome-registry-archive","formatVersion":1}'])
      assert.equal(parseManifest(text), null);
  });
});
