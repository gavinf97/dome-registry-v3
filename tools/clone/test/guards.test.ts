import assert from 'node:assert/strict';
import { chmodSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { takeLock } from '../lock';
import { assertSourceDatabase, describeError, SafeError, SOURCE_DATABASES } from '../names';
import { assertApproved, parseServerUri, readUriFile } from '../uri-file';
import { tempDir } from './servers';

describe('database names', () => {
  it('lists two sources and no more', () =>
    assert.deepEqual([...SOURCE_DATABASES], ['dome', 'dome_registry_v3_dev']));

  for (const name of ['dome', 'dome_registry_v3_dev'])
    it(`accepts ${name}`, () => assert.equal(assertSourceDatabase(name), name));

  for (const name of [
    'DOME',
    'Dome',
    ' dome',
    'dome ',
    'dome\n',
    'dome\u0000',
    'dome_observatory',
    'dome_registry',
    'Dome_Registry_V3_Dev',
    'admin',
    'local',
    'config',
    '',
    undefined,
    null,
    ['dome'],
  ])
    it(`refuses ${JSON.stringify(name)}`, () =>
      assert.throws(() => assertSourceDatabase(name), /must be one of/));

  for (const name of [
    'dome_observatory_test_registry',
    'DOME_OBSERVATORY_TEST_REGISTRY',
    'Dome_Observatory_Test_Registry',
    ' dome_observatory_test_registry',
    'dome_observatory_test_registry\n',
    'dome_observatory_ｔest_registry',
  ])
    it(`refuses ${JSON.stringify(name)} as the target`, () =>
      assert.throws(() => assertSourceDatabase(name), /same database/));
});

describe('addresses', () => {
  for (const uri of ['mongodb://127.0.0.1:27155', 'mongodb://localhost', 'mongodb://[::1]:27155/'])
    it(`accepts ${uri} as this machine`, () => assert.equal(parseServerUri(uri).loopback, true));

  it('asks for approval before the live database under any address', () => {
    const here = { uri: 'mongodb://127.0.0.1:1', loopback: true };
    assert.doesNotThrow(() => assertApproved([here], false));
    assert.throws(() => assertApproved([here], false, true), /live database/);
    assert.doesNotThrow(() => assertApproved([here], true, true));
  });

  it('sees another machine', () => {
    const remote = parseServerUri('mongodb://db.example.org:27017/?tls=true');
    assert.equal(remote.loopback, false);
    assert.throws(() => assertApproved([remote], false), /maintainer/);
    assert.doesNotThrow(() => assertApproved([remote], true));
  });

  for (const uri of [
    'mongodb://h:1/dome',
    'mongodb://h:1/dome?tls=true',
    'mongodb://h/dome_observatory_test_registry',
    'mongodb://h/%64ome',
    'mongodb://a,b',
    'mongodb+srv://h',
    'http://h',
    '',
    'mongodb://',
    'mongodb://127.0.0.1@other.example.org/x',
    'mongodb://h/?readPreference=primary',
    'mongodb://h/?replicaSet=x',
    'mongodb://h/?w=0',
    'mongodb://%2Ftmp%2Fsock',
    'mongodb://h\nmongodb://i',
  ])
    it(`refuses ${JSON.stringify(uri)}`, () => assert.throws(() => parseServerUri(uri), SafeError));

  it('does not repeat the address', () => {
    const uri = `mongodb://${'someone:example-pass'}@db.example.org/dome`;
    assert.throws(
      () => parseServerUri(uri),
      (err: Error) => !/example/.test(err.message),
    );
  });
});

describe('address files', () => {
  const dir = tempDir();
  const write = (name: string, text: string, mode: number) => {
    const path = join(dir, name);
    writeFileSync(path, text);
    chmodSync(path, mode);
    return path;
  };
  it('accepts mode 600', () =>
    assert.equal(
      readUriFile(write('ok', 'mongodb://127.0.0.1\n', 0o600), 'source').loopback,
      true,
    ));
  for (const mode of [0o644, 0o640, 0o660, 0o700])
    it(`refuses mode ${mode.toString(8)}`, () =>
      assert.throws(
        () => readUriFile(write(`m${mode}`, 'mongodb://127.0.0.1', mode), 'source'),
        /mode 600/,
      ));
  it('refuses a link, a folder and a missing file', () => {
    const real = write('real', 'mongodb://127.0.0.1', 0o600);
    symlinkSync(real, join(dir, 'link'));
    assert.throws(() => readUriFile(join(dir, 'link'), 'source'), /link/);
    assert.throws(() => readUriFile(dir, 'source'), SafeError);
    assert.throws(() => readUriFile(join(dir, 'none'), 'source'), SafeError);
    assert.throws(() => readUriFile(undefined, 'source'), SafeError);
  });
  it('refuses an address given in place of a path, without repeating it', () =>
    assert.throws(
      () => readUriFile('mongodb://db.example.org', 'source'),
      (err: Error) => /file path/.test(err.message) && !/example/.test(err.message),
    ));
});

describe('errors', () => {
  it('keeps the type and code, and drops the message', () => {
    const err = Object.assign(new Error('connect to db.example.org person@example.org'), {
      name: 'MongoServerError',
      code: 11000,
      codeName: 'DuplicateKey',
    });
    assert.equal(
      describeError(err),
      'Database or system error: MongoServerError, code 11000, DuplicateKey.',
    );
    assert.equal(describeError('db.example.org'), 'Unknown failure.');
  });
});

describe('lock', () => {
  it('refuses a second run until the first ends', () => {
    const dir = tempDir();
    const release = takeLock('clone', dir);
    assert.throws(() => takeLock('clone', dir), /holds the lock/);
    release();
    takeLock('clone', dir)();
  });
});
