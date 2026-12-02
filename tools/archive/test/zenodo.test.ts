import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { runDiscard } from '../discard';
import { runDraft } from '../draft';
import type { DraftOptions } from '../draft';
import { runExport } from '../export';
import { DRAFT_NOTE, loadExport } from '../manifest';
import { SafeError } from '../names';
import { Client } from '../net';
import { runPublish } from '../publish';
import type { PublishOptions } from '../publish';
import { refreshSite } from '../site';
import { runStatus } from '../status';
import { readToken } from '../token';
import { assertSite, LIVE, sandbox } from '../zenodo';
import { cleanUp, collector, CONCEPT, fakeEntry, FakeRegistry, FakeZenodo, tempDir, TOKEN } from './fakes';

afterEach(cleanUp);

async function setUp(count = 3) {
  const registry = await new FakeRegistry(
    Array.from({ length: count }, (_, i) => fakeEntry(i + 1)),
  ).start();
  const zenodo = await new FakeZenodo().start();
  const old = zenodo.addOld();
  const out = collector();
  const root = tempDir();
  const net = { print: out.print, retryMs: 1 };
  const sitePath = join(tempDir(), 'archive.json');
  let day = 1;
  return {
    registry,
    zenodo,
    old,
    out,
    sitePath,
    exported: (over: object = {}) =>
      runExport({
        ...net,
        origin: registry.origin,
        perSecond: 5000,
        root,
        now: new Date(Date.UTC(2026, 11, day++)),
        ...over,
      }),
    draft: (dir: string | undefined, over: Partial<DraftOptions> = {}) =>
      runDraft({
        ...net,
        site: zenodo.site,
        dir,
        token: TOKEN,
        confirm: true,
        force: false,
        ...over,
      }),
    publish: (dir: string, draft: string, over: Partial<PublishOptions> = {}) =>
      runPublish({
        ...net,
        site: zenodo.site,
        dir,
        draft,
        token: TOKEN,
        confirm: true,
        askPerson: async () => undefined,
        sitePath,
        waitMs: 1,
        ...over,
      }),
    status: (dir?: string) => runStatus({ ...net, site: zenodo.site, dir }),
    refresh: (over: object = {}) =>
      refreshSite({ ...net, site: zenodo.site, path: sitePath, ...over }),
  };
}

describe('draft', () => {
  it('is a dry run that writes nothing without --confirm', async () => {
    const t = await setUp();
    assert.equal(await t.draft(await t.exported(), { confirm: false }), null);
    assert.deepEqual(t.zenodo.written, []);
    assert.match(t.out.all(), /Dry run finished/);
  });

  it('makes one draft with the files of the export and leaves it unpublished', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const id = await t.draft(dir);
    const draft = t.zenodo.get(id!)!;
    const local = loadExport(dir);
    assert.equal(draft.submitted, false);
    assert.deepEqual(
      draft.files.map((f) => f.name).sort(),
      local.files.map((f) => f.name).sort(),
    );
    assert.equal(t.zenodo.get(t.old.id)!.files.length, 2);
    const { description, ...metadata } = draft.metadata;
    assert.deepEqual(metadata, {
      title: 'DOME Registry Download',
      creators: [{ name: 'Example, Ann' }],
      upload_type: 'dataset',
      access_right: 'open',
      license: 'cc-by-4.0',
      version: '2026.12.01',
      publication_date: '2026-12-01',
    });
    assert.match(String(description), /DOME Registry v3/);
    assert.match(t.out.all(), new RegExp(`${t.zenodo.origin}/uploads/${id}`));
    assert.equal(t.zenodo.written.filter((c) => c.endsWith('newversion')).length, 1);
    assert.ok(!t.zenodo.written.some((c) => c.endsWith('publish')));
  });

  it('keeps the token in the header of the deposit calls only', async () => {
    const t = await setUp();
    await t.draft(await t.exported());
    for (const call of t.zenodo.calls) {
      assert.ok(!call.path.includes(TOKEN));
      const deposit = /^\/api\/(deposit|files)\//.test(call.path);
      assert.equal(call.auth, deposit ? `Bearer ${TOKEN}` : undefined);
    }
    assert.ok(!t.out.all().includes(TOKEN));
    assert.ok(t.registry.headers.every((h) => !h.authorization));
  });

  it('refuses another concept before it sends anything', async () => {
    const t = await setUp();
    const site = { ...t.zenodo.site, concept: '22259905' };
    await assert.rejects(t.draft(await t.exported(), { site }), /Only Zenodo record 18301460/);
    assert.deepEqual(t.zenodo.calls, []);
    assert.throws(() => assertSite({ ...LIVE, concept: '22259905' }), /Only Zenodo record/);
    assert.throws(() => assertSite({ ...LIVE, origin: 'https://example.org' }), /Only zenodo.org/);
    assert.throws(() => assertSite({ ...sandbox('1'), origin: LIVE.origin }), /sandbox/);
    assert.doesNotThrow(() => assertSite(sandbox('1')));
  });

  it('stops when the public record belongs to another concept', async () => {
    const t = await setUp();
    t.old.concept = '22259905';
    t.zenodo.newest = () => t.old;
    await assert.rejects(t.draft(await t.exported()), /another concept/);
    assert.deepEqual(t.zenodo.written, []);
  });

  it('stops when the deposit belongs to another concept', async () => {
    const t = await setUp();
    t.zenodo.hook = (call) => {
      if (call.startsWith('GET /api/deposit/')) t.old.concept = '22259905';
    };
    await assert.rejects(t.draft(await t.exported()), /another concept/);
    assert.deepEqual(t.zenodo.written, []);
  });

  it('leaves a new draft of another concept alone', async () => {
    const t = await setUp();
    t.zenodo.hook = (call) => {
      const made = t.zenodo.versions.find((v) => !v.submitted);
      if (made && call === `GET /api/deposit/depositions/${made.id}`) made.concept = '22259905';
    };
    await assert.rejects(t.draft(await t.exported()), /another concept.*left alone/);
    assert.equal(t.zenodo.written.length, 1);
  });

  it('stops when a draft is open and does not touch it', async () => {
    for (const state of ['unsubmitted', 'inprogress']) {
      const t = await setUp();
      const other = t.zenodo.add({ submitted: state === 'inprogress', state });
      if (state === 'inprogress') t.old.state = state;
      await assert.rejects(t.draft(await t.exported()), /already open/);
      assert.ok(t.zenodo.get(other.id));
      assert.deepEqual(t.zenodo.written, []);
    }
  });

  it('does not take over a draft that someone opened in between', async () => {
    const t = await setUp();
    const dir = await t.exported();
    t.zenodo.hook = (call) => {
      if (call.endsWith('newversion'))
        t.zenodo.add({
          submitted: false,
          state: 'unsubmitted',
          created: new Date(Date.now() - 60_000).toISOString(),
        });
    };
    await assert.rejects(t.draft(dir), /may not have made.*left alone/);
    assert.equal(t.zenodo.versions.filter((v) => !v.submitted).length, 1);
    assert.equal(t.zenodo.written.length, 1);
  });

  it('does not repeat or clean up when the answer to a new version is lost', async () => {
    const t = await setUp();
    t.zenodo.hook = (call, res) => {
      if (!call.endsWith('newversion')) return false;
      res.destroy();
      return true;
    };
    await assert.rejects(t.draft(await t.exported()), /may have been made and was left alone/);
    assert.equal(t.zenodo.written.length, 1);
  });

  it('discards its own draft when Zenodo stored another file', async () => {
    const t = await setUp();
    t.zenodo.spoilUpload = true;
    const dir = await t.exported();
    await assert.rejects(t.draft(dir), /stored a different/);
    assert.deepEqual(t.zenodo.versions, [t.old]);
    assert.ok(!existsSync(join(dir, DRAFT_NOTE)));
  });

  it('discards only its own draft when an upload fails', async () => {
    const t = await setUp();
    const foreign = t.zenodo.add({ concept: '22259905', submitted: false, state: 'unsubmitted' });
    const mine = () => t.zenodo.written.filter((c) => /^DELETE .*depositions\/\d+$/.test(c));
    let uploads = 0;
    t.zenodo.hook = (call, res) => {
      if (!call.startsWith('PUT /api/files/') || ++uploads < 3) return false;
      res.writeHead(500);
      res.end(JSON.stringify({ message: `Broken, ${TOKEN}` }));
      return true;
    };
    await assert.rejects(t.draft(await t.exported()), /failed with status 500\.$/);
    assert.equal(uploads, 3);
    assert.deepEqual(t.zenodo.versions, [t.old, foreign]);
    assert.equal(mine().length, 1);
    assert.equal(t.old.files.length, 2);
    assert.ok(!t.out.all().includes(TOKEN));
  });

  it('discards its own draft when it is interrupted', async () => {
    const t = await setUp();
    const stop = new AbortController();
    t.zenodo.hook = (call) => {
      if (call.startsWith('PUT /api/files/')) stop.abort();
    };
    await assert.rejects(t.draft(await t.exported(), { signal: stop.signal }), /Stopped/);
    assert.deepEqual(t.zenodo.versions, [t.old]);
  });

  it('says which draft is left when it cannot be discarded', async () => {
    const t = await setUp();
    t.zenodo.spoilUpload = true;
    t.zenodo.hook = (call, res) => {
      if (!/^DELETE .*depositions\/\d+$/.test(call)) return false;
      res.writeHead(503);
      res.end();
      return true;
    };
    await assert.rejects(t.draft(await t.exported()), /stored a different/);
    assert.match(t.out.all(), /could not be discarded\. Discard it at/);
  });

  it('refuses redirects when it writes, and redirects to another host', async () => {
    const t = await setUp();
    const other = await new FakeZenodo().start();
    other.addOld();
    const dir = await t.exported();
    const redirect = (start: string) => {
      t.zenodo.hook = (call, res) => {
        if (!call.startsWith(start)) return false;
        res.writeHead(307, { location: `${other.origin}${call.split(' ')[1]}` });
        res.end();
        return true;
      };
    };
    redirect('GET /api/records/');
    await assert.rejects(t.draft(dir), /outside .* was refused/);
    redirect('GET /api/deposit/');
    await assert.rejects(t.draft(dir), /redirected, which is refused/);
    redirect('PUT /api/files/');
    await assert.rejects(t.draft(dir), /redirected, which is refused/);
    assert.deepEqual(other.calls, []);
    assert.deepEqual(t.zenodo.versions, [t.old]);
  });

  it('refuses a link to another host', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const origin = t.zenodo.origin;
    t.zenodo.hook = (call) => {
      // The links in the answers are made from this, and the calls still reach the same server.
      t.zenodo.origin = call.includes('/api/deposit/') ? 'https://example.org' : origin;
    };
    await assert.rejects(
      t.draft(dir, { site: { kind: 'live', origin, concept: CONCEPT } }),
      /did not say which draft/,
    );
    assert.equal(t.zenodo.written.length, 1);
  });

  it('refuses invented entries, fewer entries, and a closed record', async () => {
    const t = await setUp(1);
    t.registry.database = 'dome_registry_v3_dev';
    const sample = await t.exported({ allowSample: true });
    await assert.rejects(t.draft(sample, { force: true }), /invented entries/);
    t.registry.database = 'dome_observatory_test_registry';
    const dir = await t.exported();
    await assert.rejects(t.draft(dir), /has 1 entries and the newest version has 2/);
    t.old.metadata.access_right = 'restricted';
    await assert.rejects(t.draft(dir, { force: true }), /not open/);
    assert.deepEqual(t.zenodo.written, []);
  });

  it('never repeats a token the server sent back', async () => {
    const t = await setUp();
    t.zenodo.hook = (call, res) => {
      if (!call.startsWith('GET /api/deposit/')) return false;
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: `Bad token ${TOKEN}` }));
      return true;
    };
    await assert.rejects(t.draft(await t.exported()), (err: Error) => {
      assert.match(err.message, /failed with status 403/);
      return !err.message.includes(TOKEN);
    });
  });
});

describe('discard', () => {
  it('deletes its own draft, so that a newer export can be drafted', async () => {
    const t = await setUp();
    const first = await t.exported();
    const id = (await t.draft(first))!;
    const discard = (confirm: boolean) =>
      runDiscard({
        site: t.zenodo.site,
        dir: first,
        draft: id,
        token: TOKEN,
        confirm,
        print: t.out.print,
        retryMs: 1,
      });
    assert.equal(await discard(false), 0);
    assert.ok(t.zenodo.get(id));
    await assert.rejects(t.draft(await t.exported(), { force: true }), /already open/);
    assert.equal(await discard(true), 0);
    assert.equal(t.zenodo.get(id), undefined);
    assert.equal(existsSync(join(first, DRAFT_NOTE)), false);
    assert.ok(await t.draft(await t.exported(), { force: true }));
  });

  it('leaves alone a draft it did not make, and anything published', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const id = (await t.draft(dir))!;
    const discard = (draft: string, where = dir) =>
      runDiscard({
        site: t.zenodo.site,
        dir: where,
        draft,
        token: TOKEN,
        confirm: true,
        print: t.out.print,
        retryMs: 1,
      });
    await assert.rejects(discard(t.old.id), /was not made from this export/);
    await assert.rejects(discard(id, await t.exported()), /was not made from this export/);
    await t.publish(dir, id, { askPerson: async () => undefined });
    await assert.rejects(discard(id), /published, so it stays/);
    assert.equal(t.zenodo.get(id)!.submitted, true);
  });
});

describe('publish', () => {
  it('publishes the draft, writes the file of the site, and then finds nothing new', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const id = (await t.draft(dir))!;
    const asked: string[] = [];
    const code = await t.publish(dir, id, { askPerson: async (n) => void asked.push(n) });
    assert.equal(code, 0);
    assert.deepEqual(asked, [id]);
    assert.equal(t.zenodo.get(id)!.submitted, true);
    const site = JSON.parse(readFileSync(t.sitePath, 'utf8')) as Record<string, unknown>;
    const { files, ...rest } = site;
    assert.deepEqual(rest, {
      conceptDoi: `10.5281/zenodo.${CONCEPT}`,
      conceptUrl: `https://doi.org/10.5281/zenodo.${CONCEPT}`,
      versionDoi: `10.5281/zenodo.${id}`,
      versionUrl: `https://doi.org/10.5281/zenodo.${id}`,
      version: '2026.12.01',
      date: '2026-12-01',
      entries: 3,
    });
    assert.equal((files as unknown[]).length, 5);

    const again = await t.exported();
    const before = t.zenodo.written.length;
    assert.equal(await t.draft(again), null);
    assert.match(t.out.all(), /Nothing changed.*\nNo draft was made/);
    assert.equal(t.zenodo.written.length, before);
    assert.ok(await t.draft(again, { force: true }));
  });

  it('is a dry run without --confirm, and asks nobody', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const id = (await t.draft(dir))!;
    const askPerson = () => assert.fail('asked');
    await t.publish(dir, id, { confirm: false, askPerson });
    assert.equal(t.zenodo.get(id)!.submitted, false);
  });

  it('publishes nothing when the person does not type the number', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const id = (await t.draft(dir))!;
    const askPerson = () => Promise.reject(new SafeError('The number did not match.'));
    await assert.rejects(t.publish(dir, id, { askPerson }), /did not match/);
    assert.equal(t.zenodo.get(id)!.submitted, false);
    assert.ok(!existsSync(t.sitePath));
  });

  it('refuses a draft it did not make, and one of another concept', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const other = t.zenodo.add({ submitted: false, state: 'unsubmitted' });
    await assert.rejects(t.publish(dir, other.id), /not made from this export/);
    t.zenodo.versions.pop();
    const id = (await t.draft(dir))!;
    t.zenodo.get(id)!.concept = '22259905';
    await assert.rejects(t.publish(dir, id), /another concept/);
    await assert.rejects(t.publish(dir, '../1'), /Give the number/);
    assert.ok(!t.zenodo.written.some((c) => c.endsWith('publish')));
  });

  it('checks the files before and after the person answers', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const id = (await t.draft(dir))!;
    const draft = t.zenodo.get(id)!;
    const askPerson = async () => {
      draft.files.push({ id: 'x', name: 'other.txt', bytes: Buffer.from('x') });
    };
    await assert.rejects(t.publish(dir, id, { askPerson }), /not the files of the export/);
    draft.files.pop();
    draft.files[0]!.bytes = Buffer.from('changed');
    await assert.rejects(t.publish(dir, id), /not the files of the export/);
    assert.ok(!t.zenodo.written.some((c) => c.endsWith('publish')));
  });

  it('says to look when the answer to publishing is lost, and does not try twice', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const id = (await t.draft(dir))!;
    t.zenodo.hook = (call, res) => {
      if (!call.endsWith('/publish')) return false;
      res.destroy();
      return true;
    };
    await assert.rejects(t.publish(dir, id), /may have been published/);
    assert.equal(t.zenodo.written.filter((c) => c.endsWith('/publish')).length, 1);
  });

  it('says to refresh later when Zenodo does not show the version yet', async () => {
    const t = await setUp();
    const dir = await t.exported();
    const id = (await t.draft(dir))!;
    t.zenodo.newest = () => t.old;
    assert.equal(await t.publish(dir, id), 3);
    assert.ok(!existsSync(t.sitePath));
  });
});

describe('command line', () => {
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', resolve(__dirname, '../cli.ts'), ...args], {
      cwd: resolve(__dirname, '../..'),
      encoding: 'utf8',
      input: '123\n',
      env: { ...process.env, CLAUDECODE: '' },
    });

  it('refuses to publish without a terminal', () => {
    const { status, stderr } = cli('publish', '--draft', '123', '--confirm');
    assert.equal(status, 1);
    assert.match(stderr, /Only a person can publish/);
  });

  for (const flag of ['--yes', '--force', '--approved', '--no-confirm', '--approved-draft=123'])
    it(`has no ${flag} for publish`, () => {
      const { status, stderr } = cli('publish', '--draft', '123', '--confirm', flag);
      assert.equal(status, 2);
      assert.match(stderr, /not understood/);
    });

  it('refuses what it does not know without repeating it', () => {
    for (const args of [['draft', TOKEN], ['draft', `--token=${TOKEN}`], [TOKEN]]) {
      const { status, stderr, stdout } = cli(...args);
      assert.equal(status, 2);
      assert.ok(!(stderr + stdout).includes(TOKEN));
    }
  });

  it('needs the record number for the sandbox', () => {
    assert.match(cli('status', '--sandbox').stderr, /record number/);
    assert.match(cli('status', '--sandbox-concept', '1').stderr, /needs --sandbox/);
  });
});

describe('token file', () => {
  const file = (mode: number, content = `${TOKEN}\n`) => {
    const path = join(tempDir(), 'token');
    writeFileSync(path, content);
    chmodSync(path, mode);
    return path;
  };

  it('reads a file that only its owner can open', () =>
    assert.equal(readToken(LIVE, file(0o600)), TOKEN));

  for (const mode of [0o644, 0o640, 0o660, 0o400, 0o700])
    it(`refuses mode ${mode.toString(8)}`, () =>
      assert.throws(() => readToken(LIVE, file(mode)), /mode 600/));

  it('refuses a link, a missing file and anything but one token', () => {
    const link = join(tempDir(), 'link');
    symlinkSync(file(0o600), link);
    assert.throws(() => readToken(LIVE, link), /could not be opened/);
    assert.throws(() => readToken(LIVE, join(tempDir(), 'none')), /could not be opened/);
    for (const content of ['', 'short', `${TOKEN}\n${TOKEN}`, `ZENODO_TOKEN=${TOKEN}`])
      assert.throws(() => readToken(LIVE, file(0o600, content)), (err: Error) => {
        assert.match(err.message, /one token and nothing else/);
        return !err.message.includes(TOKEN);
      });
  });
});

describe('status and the file of the site', () => {
  it('says in words what is new, changed and gone', async () => {
    const t = await setUp();
    await t.status();
    assert.match(t.out.all(), /Newest version on Zenodo: 2026.01.19[\s\S]*Entries: 2/);
    assert.match(t.out.all(), /no export on this computer/);
    const dir = await t.exported();
    await t.status(dir);
    assert.match(t.out.all(), /whole export is new/);
    await t.publish(dir, (await t.draft(dir))!);
    t.registry.entries.shift();
    t.registry.entries.push(fakeEntry(9));
    (t.registry.entries[0]!.document.model as Record<string, string>).output = 'Another';
    await t.status(await t.exported());
    assert.match(t.out.all(), /1 new, 1 changed, 1 gone\./);
    assert.match(t.out.all(), /New: entry00009 Method 9\n {2}Changed: entry00002 Method 2\n {2}Gone: entry00001/);
    assert.ok(t.zenodo.calls.every((c) => c.auth === undefined || c.path.includes('/api/deposit/') || c.path.includes('/api/files/')));
  });

  it('shows today\'s version of the first Registry, and keeps the note while it is right', async () => {
    const t = await setUp();
    assert.equal(await t.refresh(), true);
    const site = JSON.parse(readFileSync(t.sitePath, 'utf8')) as Record<string, unknown>;
    assert.equal(site.version, '2026.01.19');
    assert.equal(site.entries, 2);
    assert.match(String(site.note), /first Registry/);
    assert.ok(t.zenodo.calls.every((c) => !c.auth && c.method === 'GET'));
    await t.refresh();
    assert.match(t.out.all(), /already shows/);
  });

  it('never shows the sandbox or another concept', async () => {
    const t = await setUp();
    const site = { ...t.zenodo.site, kind: 'sandbox' as const };
    await assert.rejects(t.refresh({ site }), /sandbox/);
    t.old.concept = '22259905';
    t.zenodo.newest = () => t.old;
    await assert.rejects(t.refresh(), /another concept/);
    assert.ok(!existsSync(t.sitePath));
  });

  it('refuses a file that does not match its checksum', async () => {
    const t = await setUp();
    t.zenodo.hook = (call, res) => {
      if (!call.endsWith('/content')) return false;
      res.end('{"total_records":5000}');
      return true;
    };
    await assert.rejects(t.refresh(), /does not match the checksum/);
  });

  it('cannot write without being told to', async () => {
    const t = await setUp();
    const client = new Client({ origin: t.zenodo.origin, token: TOKEN });
    for (const method of ['PUT', 'POST', 'DELETE'] as const)
      await assert.rejects(client.send(method, '/api/x'), /read only step/);
    for (const path of ['//example.org/x', 'https://example.org/x', 'http://a@127.0.0.1/'])
      await assert.rejects(client.send('GET', path), /was refused/);
    assert.deepEqual(t.zenodo.calls, []);
  });
});
