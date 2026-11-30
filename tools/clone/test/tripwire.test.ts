import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { MongoClient } from 'mongodb';
import { READ_COMMANDS, TRIPWIRE_EXIT, violation } from '../tripwire';
import { closeAll, connect, dbHash, reset, SOURCE_DB, SOURCE_URI } from './servers';

const run = (database: string, command: object) =>
  spawnSync(
    process.execPath,
    ['--import', 'tsx', join(__dirname, 'tripwire-child.ts'), JSON.stringify([database, command])],
    { encoding: 'utf8', cwd: join(__dirname, '../..') },
  );

describe('tripwire', () => {
  let client: MongoClient;
  let first: unknown;
  before(async () => {
    client = await connect(SOURCE_URI);
    await reset(client, SOURCE_DB);
    await client
      .db(SOURCE_DB)
      .collection<{ _id: number }>('reviews')
      .insertMany([{ _id: 1 }, { _id: 2 }]);
    first = await dbHash(client, SOURCE_DB);
  });
  after(closeAll);

  it('lets a read through', () => {
    const child = run(SOURCE_DB, { find: 'reviews' });
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stdout, /SENT/);
  });

  for (const [database, command] of [
    [SOURCE_DB, { insert: 'reviews', documents: [{ _id: 9 }] }],
    [SOURCE_DB, { update: 'reviews', updates: [{ q: {}, u: { $set: { x: 1 } }, multi: true }] }],
    [SOURCE_DB, { delete: 'reviews', deletes: [{ q: {}, limit: 0 }] }],
    [SOURCE_DB, { findAndModify: 'reviews', query: {}, update: { x: 1 } }],
    [SOURCE_DB, { aggregate: 'reviews', pipeline: [{ $out: 'other' }], cursor: {} }],
    [SOURCE_DB, { mapReduce: 'reviews', map: 'x', reduce: 'y', out: 'z' }],
    [SOURCE_DB, { create: 'other' }],
    [SOURCE_DB, { createIndexes: 'reviews', indexes: [{ key: { a: 1 }, name: 'a' }] }],
    [SOURCE_DB, { drop: 'reviews' }],
    [SOURCE_DB, { dropDatabase: 1 }],
    [SOURCE_DB, { eval: 'db.reviews.remove({})' }],
    ['admin', { renameCollection: `${SOURCE_DB}.reviews`, to: `${SOURCE_DB}.other` }],
    ['admin', { listDatabases: 1 }],
    ['other_database', { find: 'reviews' }],
  ] as const)
    it(`stops the process before ${Object.keys(command)[0]} on ${database}`, async () => {
      const child = run(database, command);
      assert.equal(child.status, TRIPWIRE_EXIT, child.stderr);
      assert.match(child.stderr, /STOPPED.*It was not sent/);
      assert.doesNotMatch(child.stdout, /SENT/);
      assert.deepEqual(await dbHash(client, SOURCE_DB), first);
    });

  it('limits a command to the listed collections', () => {
    const policy = {
      label: 't',
      database: SOURCE_DB,
      commands: { ...READ_COMMANDS, insert: ['entries'] },
    };
    const event = (collection: string) => ({
      commandName: 'insert',
      databaseName: SOURCE_DB,
      command: { insert: collection },
    });
    assert.equal(violation(policy, event('entries')), null);
    assert.match(violation(policy, event('reviews'))!, /outside the list/);
    assert.match(
      violation(policy, { commandName: 'toString', databaseName: SOURCE_DB, command: {} })!,
      /toString/,
    );
  });
});
