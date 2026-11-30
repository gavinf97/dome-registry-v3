import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import type { MongoClient } from 'mongodb';
import * as sourceModule from '../source';
import { EXIT, runClone, type CloneOptions } from '../run';
import { awkwardDocuments } from './types-fixture';
import * as t from './servers';

describe('copy', () => {
  let from: MongoClient;
  let to: MongoClient;
  let commands: string[] = [];
  let lines: string[];
  let reports: string;

  before(async () => {
    from = await t.connect(t.SOURCE_URI);
    to = await t.connect(t.TARGET_URI);
  });
  after(t.closeAll);

  beforeEach(async () => {
    await t.reset(from, t.SOURCE_DB);
    await t.reset(to, t.TARGET_DB);
    await t.reset(from, t.TARGET_DB);
    const db = from.db(t.SOURCE_DB);
    await t.insertRaw(from, t.SOURCE_DB, 'awkward', awkwardDocuments());
    await db
      .collection('reviews')
      .insertMany(
        Array.from({ length: 350 }, (_, i) => ({
          shortid: `invented${i}`,
          n: i,
          text: 'x'.repeat(i),
        })),
      );
    await db.createCollection('empty', { validator: { a: { $gt: 5 } }, validationAction: 'warn' });
    await db
      .collection('reviews')
      .createIndex({ shortid: 1, n: -1 }, { unique: true, background: true });
    await db
      .collection('reviews')
      .createIndex(
        { n: 1 },
        {
          partialFilterExpression: { n: { $gt: 3 } },
          collation: { locale: 'en', strength: 2 },
          name: 'part',
        },
      );
    await db.collection('reviews').createIndex({ text: 'text' }, { weights: { text: 3 } });
    await db.collection('awkward').createIndex({ present: 1 }, { sparse: true });
    lines = [];
    reports = t.tempDir();
    commands = [];
  });

  const options = (over: Partial<CloneOptions> = {}): CloneOptions => ({
    source: t.source,
    target: t.target,
    sourceDatabase: t.SOURCE_DB,
    confirm: true,
    remoteApproved: false,
    batchSize: 50,
    throttleMs: 0,
    print: (line) => lines.push(line),
    askPerson: async () => undefined,
    reportDirectory: reports,
    lockDirectory: t.tempDir(),
    ...over,
  });
  const report = () => JSON.parse(readFileSync(join(reports, readdirSync(reports)[0]!), 'utf8'));
  /** Turns on the server profiler, which records every write the source server receives. */
  const recordWrites = async () => {
    const db = from.db(t.SOURCE_DB);
    await db.command({ profile: 2 });
    return async () => {
      await db.command({ profile: 0 });
      const ops = await db
        .collection('system.profile')
        .find({ op: { $ne: 'query' } })
        .toArray();
      commands = ops.map((op) => `${op.op} ${Object.keys(op.command ?? {})[0]}`);
      return commands;
    };
  };
  afterEach(async () => {
    await from.db(t.SOURCE_DB).command({ profile: 0 });
  });

  for (const same of [false, true])
    it(`is exact on ${same ? 'the same server' : 'another server'}`, async () => {
      const there = same ? from : to;
      const before = await t.dbHash(from, t.SOURCE_DB);
      const code = await runClone(options(same ? { target: t.source } : {}));
      assert.equal(code, EXIT.ok, lines.join('\n'));
      for (const name of ['awkward', 'reviews', 'empty'])
        assert.deepEqual(
          await t.rawHashes(there, t.TARGET_DB, name),
          await t.rawHashes(from, t.SOURCE_DB, name),
        );
      assert.equal(
        (await t.rawHashes(there, t.TARGET_DB, 'awkward')).length,
        awkwardDocuments().length,
      );
      assert.deepEqual(await t.dbHash(from, t.SOURCE_DB), before);
      // The server's own hash agrees.
      assert.deepEqual(await t.dbHash(there, t.TARGET_DB), before);
      const indexes = await there.db(t.TARGET_DB).collection('reviews').indexes();
      assert.equal(indexes.length, 4);
      assert.equal(indexes.find((i) => i.name === 'shortid_1_n_-1')?.unique, true);
      const [empty] = await there.db(t.TARGET_DB).listCollections({ name: 'empty' }).toArray();
      assert.deepEqual((empty as { options?: object }).options, {
        validator: { a: { $gt: 5 } },
        validationAction: 'warn',
      });
    });

  it('sends only reads to the source server', async () => {
    const finish = await recordWrites();
    assert.equal(await runClone(options()), EXIT.ok, lines.join('\n'));
    const seen = await finish();
    assert.ok(seen.length > 0);
    for (const op of seen)
      assert.match(
        op,
        /^(command (listCollections|listIndexes|count|find|profile|endSessions|killCursors)|getmore getMore)$/,
      );
    assert.match(lines.join('\n'), /Left out: system.profile/);
  });

  it('gives no way to write through the source', async () => {
    const reader = await sourceModule.openSource(t.source, t.SOURCE_DB);
    assert.deepEqual(Object.keys(reader).sort(), [
      'buildInfo',
      'close',
      'count',
      'find',
      'listCollections',
      'listIndexes',
    ]);
    assert.ok(Object.isFrozen(reader));
    assert.ok(Object.values(reader).every((v) => typeof v === 'function'));
    await reader.close();
    assert.deepEqual(Object.keys(sourceModule).sort(), ['EXACT', 'MAX_TIME_MS', 'openSource']);
  });

  it('writes nothing in a dry run and prints no content', async () => {
    assert.equal(
      await runClone(options({ confirm: false, askPerson: () => assert.fail() })),
      EXIT.ok,
    );
    assert.equal((await to.db(t.TARGET_DB).listCollections().toArray()).length, 0);
    const text = lines.join('\n') + JSON.stringify(report());
    assert.match(text, /reviews: about 350 documents/);
    assert.match(text, /shortid_1_n_-1/);
    assert.doesNotMatch(text, /invented|xxx|127\.0\.0\.1|mongodb:/);
  });

  it('refuses a target that holds any collection', async () => {
    await to.db(t.TARGET_DB).createCollection('anything');
    assert.equal(await runClone(options()), EXIT.refused);
    assert.match(lines.join('\n'), /is not empty/);
    assert.equal((await to.db(t.TARGET_DB).listCollections().toArray()).length, 1);
  });

  it('refuses a target that fills while the person is being asked', async () => {
    const askPerson = async () => void (await to.db(t.TARGET_DB).createCollection('other_run'));
    assert.equal(await runClone(options({ askPerson })), EXIT.refused);
    assert.match(lines.join('\n'), /no longer empty/);
  });

  it('writes nothing when the person does not confirm', async () => {
    assert.equal(
      await runClone(options({ askPerson: () => Promise.reject(new Error('no')) })),
      EXIT.refused,
    );
    assert.equal((await to.db(t.TARGET_DB).listCollections().toArray()).length, 0);
  });

  it('refuses views and capped collections', async () => {
    await from.db(t.SOURCE_DB).createCollection('a_view', { viewOn: 'reviews', pipeline: [] });
    await from.db(t.SOURCE_DB).createCollection('capped', { capped: true, size: 4096 });
    assert.equal(await runClone(options()), EXIT.refused);
    const text = lines.join('\n');
    assert.match(text, /Refused: a_view: view/);
    assert.match(text, /Refused: capped: options capped/);
    assert.match(text, /Refused: system.views/);
    assert.equal((await to.db(t.TARGET_DB).listCollections().toArray()).length, 0);
  });

  it('reports an index that would delete data and does not make it', async () => {
    await from
      .db(t.SOURCE_DB)
      .collection('reviews')
      .createIndex({ d: 1 }, { expireAfterSeconds: 60 });
    assert.equal(await runClone(options()), EXIT.indexesMissing, lines.join('\n'));
    assert.equal(
      (await to.db(t.TARGET_DB).collection('reviews').indexes()).some((i) => i.name === 'd_1'),
      false,
    );
  });

  for (const [what, change] of [
    [
      'a changed document',
      (c: MongoClient) =>
        c
          .db(t.SOURCE_DB)
          .collection('reviews')
          .updateOne({ n: 1 }, { $set: { n: -1 } }),
    ],
    [
      'a new document',
      (c: MongoClient) =>
        c.db(t.SOURCE_DB).collection('reviews').insertOne({ n: 9999, shortid: 'new' }),
    ],
    [
      'a removed document',
      (c: MongoClient) => c.db(t.SOURCE_DB).collection('reviews').deleteOne({ n: 3 }),
    ],
    [
      'a change of number type',
      (c: MongoClient) =>
        c
          .db(t.SOURCE_DB)
          .collection('reviews')
          .updateOne({ n: 4 }, { $set: { n: 4.5 } }),
    ],
    [
      'a new index',
      (c: MongoClient) => c.db(t.SOURCE_DB).collection('awkward').createIndex({ q: 1 }),
    ],
    ['a new collection', (c: MongoClient) => c.db(t.SOURCE_DB).createCollection('late')],
  ] as const)
    for (const when of ['awkward', 'reviews'])
      it(`notices ${what} in the source while ${when} is copied`, async () => {
        let done = false;
        const afterBatch = async (collection: string) => {
          if (done || collection !== when) return;
          done = true;
          await change(from);
        };
        assert.equal(await runClone(options({ afterBatch })), EXIT.sourceChanged, lines.join('\n'));
        assert.match(lines.join('\n'), /changed during the run/);
        assert.match(lines.join('\n'), /Nothing was removed and the run cannot be resumed/);
        assert.ok((await to.db(t.TARGET_DB).listCollections().toArray()).length > 0);
      });

  it('notices a target that was altered', async () => {
    let done = false;
    const afterBatch = async (collection: string) => {
      if (done || collection !== 'reviews') return;
      done = true;
      await to.db(t.TARGET_DB).collection('awkward').deleteOne({});
    };
    assert.equal(await runClone(options({ afterBatch })), EXIT.targetDiffers, lines.join('\n'));
  });

  it('stops when asked and leaves the source as it was', async () => {
    const stop = new AbortController();
    const before = await t.dbHash(from, t.SOURCE_DB);
    const code = await runClone(
      options({ signal: stop.signal, afterBatch: async () => stop.abort() }),
    );
    assert.equal(code, EXIT.interrupted);
    assert.deepEqual(await t.dbHash(from, t.SOURCE_DB), before);
    assert.equal(await runClone(options()), EXIT.refused);
  });

  it('leaves the source as it was when the process is killed', async () => {
    const before = await t.dbHash(from, t.SOURCE_DB);
    const child = spawn(process.execPath, ['--import', 'tsx', join(__dirname, 'kill-child.ts')], {
      cwd: join(__dirname, '../..'),
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise<void>((resolve) => {
      child.stdout.on('data', () => child.kill('SIGKILL'));
      child.on('exit', () => resolve());
    });
    assert.equal(child.signalCode, 'SIGKILL');
    assert.deepEqual(await t.dbHash(from, t.SOURCE_DB), before);
    const partial = await to.db(t.TARGET_DB).collection('reviews').countDocuments();
    assert.ok(partial > 0 && partial < 350, `partial ${partial}`);
    assert.equal(await runClone(options()), EXIT.refused);
    assert.equal(await to.db(t.TARGET_DB).collection('reviews').countDocuments(), partial);
  });

  it('works from the command line, and needs a terminal to write', async () => {
    const dir = t.tempDir();
    const file = (name: string, uri: string) => {
      const path = join(dir, name);
      writeFileSync(path, uri);
      chmodSync(path, 0o600);
      return path;
    };
    const cli = async (...args: string[]) => {
      const child = spawn(
        process.execPath,
        ['--import', 'tsx', join(__dirname, '../cli.ts'), ...args],
        {
          cwd: join(__dirname, '../..'),
          env: { ...process.env, TMPDIR: dir },
        },
      );
      let output = '';
      child.stdout.on('data', (d) => (output += d));
      child.stderr.on('data', (d) => (output += d));
      const code = await new Promise((resolve) => child.on('exit', resolve));
      return { code, output };
    };
    const files = [
      '--source-uri-file',
      file('s', t.SOURCE_URI),
      '--target-uri-file',
      file('t', t.TARGET_URI),
    ];
    const dry = await cli(...files, '--source-db', t.SOURCE_DB);
    assert.equal(dry.code, EXIT.ok, dry.output);
    assert.doesNotMatch(dry.output, /127\.0\.0\.1|mongodb:/);
    const write = await cli(...files, '--source-db', t.SOURCE_DB, '--confirm');
    assert.equal(write.code, EXIT.refused, write.output);
    assert.match(write.output, /must confirm this in a terminal/);
    assert.equal((await to.db(t.TARGET_DB).listCollections().toArray()).length, 0);
    assert.equal((await cli(...files, '--source-db', 'DOME')).code, EXIT.refused);
    assert.equal((await cli(...files)).code, EXIT.refused);
    const remote = await cli(
      '--source-uri-file',
      file('r', 'mongodb://db.invalid:1'),
      ...files.slice(2),
      '--source-db',
      'dome',
    );
    assert.match(remote.output, /another machine/);
    const typed = await cli('mongodb://db.example.org', ...files);
    assert.equal(typed.code, EXIT.usage);
    assert.doesNotMatch(typed.output, /example/);
  });
});
