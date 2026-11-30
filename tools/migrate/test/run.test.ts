import assert from 'node:assert/strict';
import { chmodSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Document, MongoClient } from 'mongodb';
import { spawnSync } from 'node:child_process';
import {
  closeAll,
  connect,
  dbHash,
  rawHashes,
  reset,
  target,
  TARGET_DB,
  TARGET_URI,
  tempDir,
} from '../../clone/test/servers';
import { openMigrationDb } from '../database';
import { EXIT, readJournalFile, runMigration, type MigrateOptions } from '../run';
import { mapReview } from '../map-review';
import { runRemove, type RemoveOptions } from '../remove';
import { seal } from '../audit';
import { runVerify } from '../verify';
import { confirmByName } from '../../clone/confirm';
import { BSON } from 'mongodb';
import { BLOCKED, messyReviews, USERS } from './v1-fixture';

const KEY = 'k'.repeat(64);

describe('migration', () => {
  let client: MongoClient;
  let lines: string[];
  let reports: string;
  const db = () => client.db(TARGET_DB);
  const reviews = () =>
    Object.entries(messyReviews())
      .filter(([name]) => !BLOCKED.includes(name))
      .map(([, doc]) => doc);

  const published = () => reviews().filter((r) => r.public === true);

  before(async () => {
    client = await connect(TARGET_URI);
  });
  after(closeAll);
  beforeEach(async () => {
    await reset(client, TARGET_DB);
    await db().collection('users').insertMany(USERS);
    await db().collection('reviews').insertMany(reviews());
    await db().collection('reviews-new').insertOne({ other: true });
    await db().collection('entries').createIndex({ shortid: 1 }, { unique: true });
    await db().collection('entries').createIndex({ uuid: 1 }, { unique: true });
    await db()
      .collection('entries')
      .createIndex({ 'legacy.v1Id': 1 }, { unique: true, sparse: true });
    await db()
      .collection('revisions')
      .createIndex(
        { entryId: 1, versionNumber: 1 },
        { unique: true, partialFilterExpression: { versionNumber: { $exists: true } } },
      );
    await db().collection('audit_events').createIndex({ stream: 1, seq: 1 }, { unique: true });
    lines = [];
    reports = tempDir();
  });

  const options = (over: Partial<MigrateOptions> = {}): MigrateOptions => ({
    address: target,
    confirm: true,
    remoteApproved: false,
    signingKey: KEY,
    journals: new Map(),
    print: (line) => lines.push(line),
    askPerson: async () => undefined,
    reportDirectory: reports,
    lockDirectory: tempDir(),
    ...over,
  });
  const verify = (signingKey: string | undefined = KEY) =>
    runVerify({
      address: target,
      remoteApproved: false,
      signingKey,
      print: (line) => lines.push(line),
      reportDirectory: reports,
    });
  const lastReport = (): Document => {
    const files = readdirSync(reports)
      .filter((f) => /^migrate-2/.test(f))
      .sort();
    return JSON.parse(readFileSync(join(reports, files.at(-1)!), 'utf8'));
  };
  const count = async () => ({
    entries: await db().collection('entries').countDocuments(),
    revisions: await db().collection('revisions').countDocuments(),
    events: await db().collection('audit_events').countDocuments(),
  });

  it('imports every review, verifies, and leaves the raw copy as it was', async () => {
    const before = await dbHash(client, TARGET_DB);
    assert.equal(await runMigration(options()), EXIT.ok, lines.join('\n'));
    const n = published().length;
    assert.deepEqual(await count(), { entries: n, revisions: n, events: n });
    const after = await dbHash(client, TARGET_DB);
    for (const name of ['reviews', 'users', 'reviews-new']) assert.equal(after[name], before[name]);
    assert.equal(await verify(), 0, lines.join('\n'));
    assert.equal((await db().listCollections({ name: 'accounts' }).toArray()).length, 0);
  });

  it('does nothing the second time', async () => {
    await runMigration(options());
    const first = await dbHash(client, TARGET_DB);
    assert.equal(await runMigration(options()), EXIT.ok, lines.join('\n'));
    assert.deepEqual(await dbHash(client, TARGET_DB), first);
    assert.deepEqual(lastReport().states, { unchanged: published().length });
  });

  it('writes nothing in a dry run and needs no key', async () => {
    const before = await dbHash(client, TARGET_DB);
    assert.equal(
      await runMigration(
        options({ confirm: false, signingKey: undefined, askPerson: () => assert.fail() }),
      ),
      EXIT.ok,
    );
    assert.deepEqual(await dbHash(client, TARGET_DB), before);
    assert.ok(readdirSync(reports).some((f) => f.startsWith('migrate-journal-lookup')));
  });

  it('writes nothing without confirmation, a key or the indexes', async () => {
    const before = await count();
    assert.equal(
      await runMigration(options({ askPerson: () => Promise.reject(new Error('no')) })),
      EXIT.refused,
    );
    await assert.rejects(runMigration(options({ signingKey: undefined })), /signing-key-file/);
    await db().collection('entries').dropIndex('uuid_1');
    assert.equal(await runMigration(options()), EXIT.refused);
    assert.match(lines.join('\n'), /entries uuid/);
    assert.deepEqual(await count(), before);
  });

  it('imports in steps with a limit', async () => {
    await runMigration(options({ limit: 3 }));
    assert.equal((await count()).entries, 3);
    await runMigration(options({ limit: 3 }));
    assert.equal((await count()).entries, 6);
    await runMigration(options());
    assert.equal(await verify(), 0, lines.join('\n'));
  });

  for (const collection of ['revisions', 'entries', 'audit_events'])
    it(`completes a run that stopped after writing to ${collection}`, async () => {
      let writes = 0;
      const afterWrite = async (name: string) => {
        if (name === collection && ++writes === 4) throw new Error('stopped');
      };
      assert.equal(await runMigration(options({ afterWrite })), EXIT.refused);
      assert.notEqual((await count()).entries, published().length);
      assert.equal(await runMigration(options()), EXIT.ok, lines.join('\n'));
      const n = published().length;
      assert.deepEqual(await count(), { entries: n, revisions: n, events: n });
      assert.equal(await verify(), 0, lines.join('\n'));
    });

  it('leaves an entry alone when a person has edited it', async () => {
    await runMigration(options());
    const entry = (await db().collection('entries').findOne({ shortid: 'inv0000001' }))!;
    await db()
      .collection('entries')
      .updateOne(
        { _id: entry._id },
        { $set: { isAiGenerated: true, updatedAt: new Date() }, $inc: { rev: 1 } },
      );
    await db()
      .collection('reviews')
      .updateOne({ shortid: 'inv0000001' }, { $set: { 'dataset.splits': 'Changed.' } });
    const before = await rawHashes(client, TARGET_DB, 'entries');
    assert.equal(await runMigration(options()), EXIT.needsDecision);
    assert.deepEqual(await rawHashes(client, TARGET_DB, 'entries'), before);
    assert.deepEqual(lastReport().attention, {
      'source changed, entry left alone': ['inv0000001'],
    });
    assert.equal(await verify(), 1);
    assert.match(lines.join('\n'), /the raw record changed after the import/);
  });

  it('reports an edited entry when the source is the same', async () => {
    await runMigration(options());
    await db()
      .collection('entries')
      .updateOne({ shortid: 'inv0000001' }, { $inc: { rev: 1 } });
    assert.equal(await runMigration(options()), EXIT.ok);
    assert.deepEqual(lastReport().attention, { 'edited since import': ['inv0000001'] });
  });

  it('leaves an untouched entry alone too when its source changed', async () => {
    await runMigration(options());
    await db()
      .collection('reviews')
      .updateOne({ shortid: 'inv0000003' }, { $set: { 'dataset.splits': 'Changed.' } });
    const before = await dbHash(client, TARGET_DB);
    assert.equal(await runMigration(options()), EXIT.needsDecision);
    assert.deepEqual(await dbHash(client, TARGET_DB), before);
  });

  it('does not use a half-written revision that differs', async () => {
    let stopped = false;
    await runMigration(
      options({
        afterWrite: async (name) => {
          if (name === 'revisions' && !stopped) {
            stopped = true;
            throw new Error('stopped');
          }
        },
      }),
    );
    await db()
      .collection('revisions')
      .updateOne({}, { $set: { changeNote: 'Someone changed this.' } });
    assert.equal(await runMigration(options()), EXIT.needsDecision);
    assert.equal(lastReport().attention.conflict.length, 1);
    assert.equal(
      (await db().collection('revisions').findOne({ changeNote: 'Someone changed this.' }))?.rev,
      0,
    );
  });

  it('reports a short id already used by a new entry', async () => {
    await db().collection('entries').insertOne({ shortid: 'inv0000001', uuid: 'another' });
    assert.equal(await runMigration(options()), EXIT.needsDecision);
    assert.deepEqual(lastReport().attention.conflict, ['inv0000001']);
  });

  it('blocks records with a missing or shared id and imports the rest', async () => {
    const messy = messyReviews();
    await db()
      .collection('reviews')
      .insertMany(BLOCKED.map((name) => messy[name]!));
    assert.equal(await runMigration(options()), EXIT.needsDecision);
    const report = lastReport();
    assert.equal(report.blocked.length, 4);
    assert.deepEqual(
      report.duplicateShortids.map((d: Document) => [d.shortid, d.records.length]),
      [['duplicate1', 2]],
    );
    assert.equal((await count()).entries, published().length);
    assert.equal(await verify(), 1);
  });

  it('reports duplicates, scores, journals and owners', async () => {
    await runMigration(
      options({
        confirm: false,
        journals: new Map([
          ['inv0000001', '101234567'],
          ['nosuchid', '1'],
        ]),
      }),
    );
    const report = lastReport();
    assert.deepEqual(
      report.duplicatePapers.map((d: Document) => [d.kind, d.id, d.shortids.length]),
      [['doi', '10.1000/invented.url', 2]],
    );
    assert.ok(report.scoreDifferences.some((d: Document) => d.old === 17 && d.new === 19));
    assert.equal(report.journalsUnresolved.length, published().length - 1);
    assert.deepEqual(report.journalMappingUnknownShortids, ['nosuchid']);
    assert.equal(report.notes['owner_not_found user'].length, 1);
    assert.deepEqual(report.ignored, ['reviews-new']);
    const text =
      lines.join('\n') +
      readdirSync(reports)
        .map((f) => readFileSync(join(reports, f), 'utf8'))
        .join('');
    assert.doesNotMatch(
      text,
      /@example\.org|Invented Person|Second Invented|0000-000|Invented answer|127\.0\.0\.1/,
    );
  });

  it('finds tampering and wrong keys', async () => {
    await runMigration(options());
    assert.equal(await verify('x'.repeat(64)), 1);
    const break_ = async (
      collection: string,
      filter: Document,
      change: Document,
      expected: RegExp,
    ) => {
      const old = (await db().collection(collection).findOne(filter))!;
      await db().collection(collection).updateOne({ _id: old._id }, change);
      lines = [];
      assert.equal(await verify(), 1, String(expected));
      assert.match(lines.join('\n'), expected);
      await db().collection(collection).replaceOne({ _id: old._id }, old);
    };
    await break_('audit_events', {}, { $set: { scoreAfter: 1 } }, /chain does not verify/);
    await break_(
      'revisions',
      { state: 'published' },
      { $set: { 'content.model.output': 'x' } },
      /imported version was altered/,
    );
    await break_(
      'revisions',
      { state: 'published' },
      { $set: { 'content.model.output': 5 } },
      /does not follow schema/,
    );
    await break_('revisions', {}, { $set: { 'score.total': 3 } }, /stored score is wrong/);
    await break_('entries', {}, { $set: { shortid: 'changed' } }, /short id does not lead/);
    await break_('entries', {}, { $set: { 'legacy.listScore': 0.5 } }, /legacy listScore differs/);
    await break_('entries', {}, { $set: { email: 'invented@example.org' } }, /name or address/);
    await break_(
      'entries',
      { publishedVersions: 1 },
      { $set: { publishedRevisionId: USERS[0]!._id } },
      /does not lead to a revision/,
    );
    lines = [];
    assert.equal(await verify(), 0, lines.join('\n'));
  });

  it('can only insert into its three collections', async () => {
    const script = `
      const { openMigrationDb } = require('./migrate/database');
      const { target } = require('./clone/test/servers');
      openMigrationDb(target, 'write', false).then((d) => d.insert('reviews', { x: 1 })).then(() => console.log('SENT'));`;
    const child = spawnSync(process.execPath, ['--import', 'tsx', '-e', script], {
      encoding: 'utf8',
      cwd: join(__dirname, '../..'),
    });
    assert.equal(child.status, 86, child.stderr);
    assert.match(child.stderr, /insert on a collection outside the list/);
    const reader = await openMigrationDb(target, 'read', false);
    await assert.rejects(reader.insert('entries', {}), /read only/);
    await reader.close();
  });

  describe('leaving entries out', () => {
    const LISTED = 'inv0000001';
    /** What an earlier version of the import did with a draft. */
    const importDrafts = async () => {
      for (const review of reviews().filter((r) => r.public !== true)) {
        const result = mapReview(BSON.serialize(review), { owners: new Map(), journals: new Map() });
        assert.ok(result.state === 'ready');
        const { entry, revision, event } = result.mapped;
        const sealed = { ...event, at: new Date() };
        await db().collection('revisions').insertOne(revision);
        await db().collection('entries').insertOne(entry);
        await db().collection('audit_events').insertOne({ ...sealed, hash: seal(KEY, sealed) });
      }
    };
    const remove = (over: Partial<RemoveOptions> = {}) =>
      runRemove({
        address: target,
        confirm: true,
        remoteApproved: false,
        exclude: new Set([LISTED]),
        print: (line) => lines.push(line),
        askPerson: async () => undefined,
        reportDirectory: reports,
        lockDirectory: tempDir(),
        ...over,
      });
    const verifyWithout = () =>
      runVerify({
        address: target,
        remoteApproved: false,
        signingKey: KEY,
        exclude: new Set([LISTED]),
        print: (line) => lines.push(line),
        reportDirectory: reports,
      });
    const others = async () => {
      const all = await dbHash(client, TARGET_DB);
      return Object.fromEntries(
        Object.entries(all).filter(([n]) => !['entries', 'revisions', 'audit_events'].includes(n)),
      );
    };

    it('does not import a listed entry', async () => {
      await runMigration(options({ exclude: new Set([LISTED]) }));
      assert.equal(await db().collection('entries').countDocuments({ shortid: LISTED }), 0);
      assert.equal(await verifyWithout(), 0, lines.join('\n'));
    });

    it('removes untouched drafts and listed entries and nothing else', async () => {
      await runMigration(options());
      await importDrafts();
      assert.equal((await count()).entries, reviews().length);
      assert.equal(await verifyWithout(), 1);
      const before = await others();
      const first = await dbHash(client, TARGET_DB);
      assert.equal(await remove({ confirm: false, askPerson: () => assert.fail() }), EXIT.ok);
      assert.deepEqual(await dbHash(client, TARGET_DB), first);
      assert.equal(await remove(), EXIT.ok, lines.join('\n'));
      const n = published().length - 1;
      assert.deepEqual(await count(), { entries: n, revisions: n, events: n });
      assert.deepEqual(await others(), before);
      assert.equal(await verifyWithout(), 0, lines.join('\n'));
      assert.ok(readdirSync(reports).some((f) => f.startsWith('remove-backup')));
      assert.equal(await runMigration(options({ exclude: new Set([LISTED]) })), EXIT.ok);
      assert.deepEqual(await count(), { entries: n, revisions: n, events: n });
      assert.equal(await runMigration(options()), EXIT.ok);
      assert.equal((await count()).entries, n + 1);
    });

    for (const collection of ['entries', 'revisions', 'audit_events'])
      it(`finishes a removal that stopped after ${collection}`, async () => {
        await runMigration(options());
        await importDrafts();
        let deletes = 0;
        const afterDelete = async (name: string) => {
          if (name === collection && ++deletes === 2) throw new Error('stopped');
        };
        assert.equal(await remove({ afterDelete }), EXIT.refused);
        assert.equal(await remove(), EXIT.ok, lines.join('\n'));
        assert.equal(await verifyWithout(), 0, lines.join('\n'));
      });

    it('keeps an entry that someone has worked on', async () => {
      await runMigration(options());
      const entry = (await db().collection('entries').findOne({ shortid: LISTED }))!;
      for (const change of [
        { $set: { rev: 1 } },
        { $set: { ownerId: USERS[0]!._id } },
        { $set: { shortid: 'other' } },
      ]) {
        await db().collection('entries').updateOne({ _id: entry._id }, change);
        assert.equal(await remove(), EXIT.needsDecision);
        assert.ok(await db().collection('entries').findOne({ _id: entry._id }));
        await db().collection('entries').replaceOne({ _id: entry._id }, entry);
      }
      const extra = { stream: String(entry._id), seq: 2, action: 'edited' };
      await db().collection('audit_events').insertOne(extra);
      assert.equal(await remove(), EXIT.needsDecision);
      assert.ok(await db().collection('entries').findOne({ _id: entry._id }));
    });

    it('refuses a wrong name, an unknown short id and another connection', async () => {
      await runMigration(options());
      const before = await dbHash(client, TARGET_DB);
      assert.equal(await remove({ askPerson: confirmByName('dome') }), EXIT.refused);
      assert.equal(await remove({ exclude: new Set(['nosuchid']) }), EXIT.refused);
      const writer = await openMigrationDb(target, 'write', false);
      await assert.rejects(
        writer.remove('entries', { _id: USERS[0]!._id }),
        /cannot remove/,
      );
      await writer.close();
      const remover = await openMigrationDb(target, 'remove', false);
      await assert.rejects(remover.remove('entries', {} as never), /exact id/);
      await assert.rejects(remover.insert('entries', {}), /read only/);
      await remover.close();
      assert.deepEqual(await dbHash(client, TARGET_DB), before);
    });
  });

  it('checks the journal file', () => {
    const path = join(tempDir(), 'journals.json');
    const read = (value: unknown) => {
      writeFileSync(path, JSON.stringify(value));
      return readJournalFile(path);
    };
    assert.equal(read({ abc: 'server:bioRxiv' }).get('abc'), 'server:bioRxiv');
    for (const bad of [[], null, { a: 1 }, { a: '' }, { a: '$x' }, { '': 'x' }])
      assert.throws(() => read(bad), /journal/);
  });

  it('works from the command line', async () => {
    const dir = tempDir();
    const uri = join(dir, 'uri');
    writeFileSync(uri, TARGET_URI);
    chmodSync(uri, 0o600);
    const cli = (...args: string[]) =>
      spawnSync(
        process.execPath,
        ['--import', 'tsx', 'migrate/cli.ts', ...args, '--uri-file', uri],
        {
          encoding: 'utf8',
          cwd: join(__dirname, '../..'),
          env: { ...process.env, TMPDIR: dir },
        },
      );
    const dry = cli('run');
    assert.equal(dry.status, 0, dry.stderr + dry.stdout);
    assert.equal(cli('run', '--confirm').status, EXIT.refused);
    assert.equal(cli('drop').status, EXIT.usage);
    assert.equal(cli('run', '--limit', '0').status, EXIT.usage);
    await runMigration(options());
    assert.equal(cli('verify').status, 0);
  });
});
