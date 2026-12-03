import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Connection, Types } from 'mongoose';
import { FakeIssuer } from '../auth/testing/fake-issuer';
import { Browser, Seams, startApp } from '../auth/testing/test-app';
import { ORIGIN, providerAt, testConfig } from '../auth/testing/test-config';
import { sha256 } from '../common/signing';
import * as m from '../models';
import type { Actor } from '../permissions/permissions';
import { People } from '../seams';
import { clearTestDb, openTestDb } from '../testing/db';
import { AccountsAdminService } from './accounts-admin.service';

const ORCID = '0000-0002-1825-0097';
const OTHER = '0000-0001-5109-3700';

describe('accounts', () => {
  let issuer: FakeIssuer;
  let orcid: FakeIssuer;
  let app: NestExpressApplication;
  let db: Connection;
  let testDb: Connection;
  const seams = new Seams();

  beforeAll(async () => {
    Logger.overrideLogger(false);
    testDb = await openTestDb();
    issuer = await new FakeIssuer().start();
    orcid = await new FakeIssuer().start();
    ({ app, db } = await startApp(
      testConfig({
        admins: [`${issuer.issuer}|the-admin`],
        providers: [
          providerAt(issuer),
          providerAt(orcid, { id: 'orcid', pkce: false, scopes: 'openid' }),
        ],
      }),
      seams,
    ));
  });
  beforeEach(async () => {
    await clearTestDb(testDb);
    seams.reset();
  });
  afterEach(() => jest.useRealTimers());
  afterAll(async () => {
    await app.close();
    await testDb.close();
    await issuer.stop();
    await orcid.stop();
  });

  const accounts = () => db.model<m.Account>(m.ACCOUNT_MODEL);
  const signedIn = async (sub = 'p1', claims = {}): Promise<Browser> => {
    const browser = new Browser(app);
    await browser.signIn(issuer, { sub, name: `Person ${sub}`, ...claims });
    return browser;
  };
  const viaOrcid = async (sub = ORCID): Promise<Browser> => {
    const browser = new Browser(app);
    await browser.signIn(orcid, { sub, name: 'Ada Example' }, { provider: 'orcid' });
    return browser;
  };
  const at = (ms: number) => {
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'setInterval',
        'clearTimeout',
        'clearInterval',
        'queueMicrotask',
      ],
    });
    jest.setSystemTime(Date.now() + ms);
  };
  const tokenIn = (link: string) => new URL(link).hash.slice('#token='.length);

  it('needs a sign in on every account route', async () => {
    const nobody = new Browser(app);
    for (const path of ['claims', 'tokens', 'export'])
      await nobody.get(`/api/account/${path}`).expect(401);
    await nobody.write('patch', '/api/account', { name: 'x' }).expect(401);
    await nobody.write('delete', '/api/account').expect(401);
    await nobody.write('post', '/api/account/confirm-email', { token: 'a'.repeat(43) }).expect(401);
  });

  describe('profile', () => {
    it('changes named fields and records which ones', async () => {
      const browser = await signedIn();
      const res = await browser
        .write('patch', '/api/account', { name: ' Ada‮ Example ', showName: true, alerts: 'off' })
        .expect(200);
      expect(res.body).toMatchObject({ name: 'Ada Example', showName: true, alerts: 'off' });
      const event = seams.audit.find((e) => e.action === 'account.changed')!;
      expect(event.changedFields!.sort()).toEqual(['alerts', 'name', 'showName']);
      expect(JSON.stringify(event)).not.toContain('Ada');
    });

    it.each([
      { isAdmin: true },
      { orcid: ORCID },
      { suspended: false },
      { identities: [] },
      { curatorOf: ['J1'] },
      { $set: { suspended: false } },
      { 'identities.0.subject': 'the-admin' },
    ])('refuses %p', async (body) => {
      await (await signedIn()).write('patch', '/api/account', body).expect(400);
    });
  });

  describe('email', () => {
    it('keeps the address from a provider unconfirmed', async () => {
      const browser = await signedIn('p1', { email: 'ada@example.org', email_verified: true });
      expect(await browser.account()).toMatchObject({
        email: 'ada@example.org',
        emailConfirmed: false,
      });
      const id = new Types.ObjectId((await browser.account()).id);
      expect(await app.get(People).contact(id)).toBeNull();
      expect(seams.mail).toEqual([]);
    });

    it('confirms with a link that works once', async () => {
      const browser = await signedIn();
      const res = await browser.write('patch', '/api/account', { email: 'ada@example.org' });
      expect(res.body).toMatchObject({ email: 'ada@example.org', emailConfirmed: false });
      const [mail] = seams.mail;
      expect(mail).toMatchObject({ to: 'ada@example.org' });
      expect(mail!.link.startsWith(`${ORIGIN}/account/confirm-email#token=`)).toBe(true);
      const token = tokenIn(mail!.link);
      const row = JSON.stringify(await accounts().findOne().lean());
      expect(row).not.toContain(token);
      expect(row).toContain(sha256(token));
      expect(JSON.stringify(res.body) + mail!.key).not.toContain(sha256(token));

      const confirm = () => browser.write('post', '/api/account/confirm-email', { token });
      await confirm().expect(204);
      const account = await browser.account();
      expect(account.emailConfirmed).toBe(true);
      expect(await app.get(People).contact(new Types.ObjectId(account.id))).toEqual({
        email: 'ada@example.org',
        alerts: 'immediate',
      });
      await confirm().expect(400);
    });

    it('refuses an expired link, another person and a replaced link', async () => {
      const browser = await signedIn();
      await browser.write('patch', '/api/account', { email: 'bea@example.org' }).expect(200);
      const first = tokenIn(seams.mail[0]!.link);
      const other = await signedIn('p2');
      await other.write('post', '/api/account/confirm-email', { token: first }).expect(400);

      at(2 * 60_000);
      await browser.write('patch', '/api/account', { email: 'cy@example.org' }).expect(200);
      await browser.write('post', '/api/account/confirm-email', { token: first }).expect(400);
      const second = tokenIn(seams.mail[1]!.link);
      // The session is shorter than the link, so the row is moved instead of the clock.
      await accounts().updateMany({}, { $set: { emailTokenExpires: new Date(Date.now() - 1) } });
      await browser.write('post', '/api/account/confirm-email', { token: second }).expect(400);
      expect((await browser.account()).emailConfirmed).toBe(false);
    });

    it('limits messages and needs a new confirmation after a change', async () => {
      const browser = await signedIn();
      await browser.write('patch', '/api/account', { email: 'dee@example.org' }).expect(200);
      await browser.write('patch', '/api/account', { email: 'eve@example.org' }).expect(429);
      expect(seams.mail).toHaveLength(1);
      await browser
        .write('post', '/api/account/confirm-email', { token: tokenIn(seams.mail[0]!.link) })
        .expect(204);
      await browser.write('patch', '/api/account', { email: 'dee@example.org' }).expect(200);
      expect((await browser.account()).emailConfirmed).toBe(true);
      at(5 * 60_000);
      await browser.write('patch', '/api/account', { email: 'fay@example.org' }).expect(200);
      expect((await browser.account()).emailConfirmed).toBe(false);
      await browser.write('patch', '/api/account', { email: '' }).expect(200);
      expect(await browser.account()).not.toHaveProperty('email');
    });
  });

  describe('claims', () => {
    const entry = (shortid: string, over: object = {}) =>
      db.model(m.ENTRY_MODEL).create({
        shortid,
        uuid: shortid,
        legacy: { v1Id: shortid, sourceHash: 'x', ownerOrcid: ORCID },
        createdAt: new Date(),
        updatedAt: new Date(),
        ...over,
      });
    const row = (shortid: string) =>
      db.model<m.Entry>(m.ENTRY_MODEL).findOne({ shortid }).lean<m.Entry>();

    it('lists and claims entries with the verified ORCID iD', async () => {
      const revision = await db.model<m.Revision>(m.REVISION_MODEL).create({
        entryId: new Types.ObjectId(),
        state: 'published',
        schemaVersion: '1.0.0',
        publication: { title: 'A paper', authors: 'A', journal: 'J', year: '2020', doi: '' },
        content: {},
        score: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await entry('mine', { publishedRevisionId: revision._id });
      await entry('other', { legacy: { v1Id: 'o', sourceHash: 'x', ownerOrcid: OTHER } });
      await entry('taken', { ownerId: new Types.ObjectId() });
      await entry('locked', { locked: true });
      const browser = await viaOrcid();
      const list = await browser.get('/api/account/claims').expect(200);
      expect(list.body).toEqual([
        {
          id: 'mine',
          title: 'A paper',
          authors: 'A',
          journal: 'J',
          year: '2020',
          doi: '',
          published: true,
        },
      ]);
      const res = await browser
        .write('post', '/api/account/claims', { ids: ['mine', 'other', 'taken', 'locked', 'none'] })
        .expect(200);
      expect(res.body).toEqual({
        claimed: ['mine'],
        refused: ['other', 'taken', 'locked', 'none'],
      });
      const claimed = (await row('mine'))!;
      expect(String(claimed.ownerId)).toBe((await browser.account()).id);
      expect(claimed.rev).toBe(1);
      expect(seams.audit).toContainEqual(
        expect.objectContaining({ stream: String(claimed._id), action: 'entry.claimed' }),
      );
      expect((await browser.get('/api/account/claims')).body).toEqual([]);
    });

    it('never claims by email or by an ORCID iD that another provider repeats', async () => {
      await entry('mine');
      const browser = await signedIn('p1', { eduperson_orcid: ORCID, email: 'ada@example.org' });
      expect((await browser.get('/api/account/claims').expect(200)).body).toEqual([]);
      await browser.write('post', '/api/account/claims', { ids: ['mine'] }).expect(403);
      // An iD written into the row without an ORCID login does not count.
      await accounts().updateMany({}, { $set: { orcid: ORCID } });
      await browser.write('post', '/api/account/claims', { ids: ['mine'] }).expect(403);
      expect((await row('mine'))!.ownerId).toBeNull();
    });

    it('lets one of several simultaneous claims win', async () => {
      await entry('mine');
      const browser = await viaOrcid();
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          browser.write('post', '/api/account/claims', { ids: ['mine'] }),
        ),
      );
      expect(
        results.filter((r) => (r.body as { claimed: string[] }).claimed.length === 1),
      ).toHaveLength(1);
      expect((await row('mine'))!.rev).toBe(1);
    });

    it('puts the entry back when the trail cannot be written', async () => {
      await entry('mine');
      const browser = await viaOrcid();
      seams.auditFails = true;
      await browser.write('post', '/api/account/claims', { ids: ['mine'] }).expect(500);
      expect((await row('mine'))!.ownerId).toBeNull();
    });
  });

  describe('export and delete', () => {
    it('exports only the person and no secrets', async () => {
      const browser = await signedIn('p1', { email: 'ada@example.org' });
      await signedIn('p2', { email: 'someone@example.org' });
      const made = await browser.write('post', '/api/account/tokens', { name: 'Skill', days: 2 });
      await browser.write('patch', '/api/account', { email: 'gil@example.org' }).expect(200);
      const claim = (requestedBy: string, message: string) =>
        db.model(m.CLAIM_REQUEST_MODEL).create({
          entryId: new Types.ObjectId(),
          requestedBy: new Types.ObjectId(requestedBy),
          message,
          state: 'open',
          createdAt: new Date(),
        });
      await claim((await browser.account()).id, 'I wrote the paper.');
      await claim(new Types.ObjectId().toHexString(), 'Someone else wrote this.');
      const res = await browser.get('/api/account/export').expect(200);
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        account: { email: 'gil@example.org', logins: [{ subject: 'p1' }] },
        tokens: [{ name: 'Skill' }],
        claimRequests: [{ message: 'I wrote the paper.', state: 'open' }],
      });
      expect(res.text).not.toContain('Someone else wrote this.');
      expect(res.text).not.toContain('someone@example.org');
      expect(res.text).not.toContain((made.body as { token: string }).token);
      expect(res.text).not.toMatch(/hash|signature/i);
    });

    it('removes personal data, ends access and keeps entries', async () => {
      const browser = await viaOrcid();
      const copy = new Browser(app);
      copy.cookies = new Map(browser.cookies);
      const { id } = await browser.account();
      await browser.write('patch', '/api/account', { email: 'hal@example.org' }).expect(200);
      await browser
        .write('post', '/api/account/confirm-email', { token: tokenIn(seams.mail[0]!.link) })
        .expect(204);
      await browser.write('post', '/api/account/tokens', { name: 'Skill', days: 2 }).expect(201);
      const job = (key: string, to: string) =>
        db.model(m.MAIL_MODEL).create({
          key,
          to,
          template: 't',
          nextAttemptAt: new Date(),
          createdAt: new Date(),
        });
      await job('1', 'hal@example.org');
      await job('2', 'someone@example.org');
      await db.model(m.ENTRY_MODEL).create({
        shortid: 'kept',
        uuid: 'kept',
        ownerId: new Types.ObjectId(id),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const claims = db.model(m.CLAIM_REQUEST_MODEL);
      for (const state of ['open', 'declined'])
        await claims.create({
          entryId: new Types.ObjectId(),
          requestedBy: new Types.ObjectId(id),
          message: '',
          state,
          createdAt: new Date(),
        });

      await browser.write('delete', '/api/account').expect(204);
      expect(await claims.find().distinct('state')).toEqual(['declined']);
      expect(browser.cookies.size).toBe(0);
      expect(await copy.me()).toEqual({ account: null });
      const row = (await accounts().findById(id).lean<m.Account>())!;
      expect(row).toEqual({
        _id: row._id,
        identities: [],
        displayName: 'Former contributor',
        showName: false,
        alerts: 'off',
        suspended: false,
        createdAt: row.createdAt,
        deletedAt: row.deletedAt,
      });
      expect(await db.model(m.SESSION_MODEL).countDocuments()).toBe(0);
      expect(await db.model(m.API_TOKEN_MODEL).countDocuments()).toBe(0);
      expect(await db.model(m.MAIL_MODEL).countDocuments()).toBe(1);
      expect(await db.model(m.ENTRY_MODEL).countDocuments({ shortid: 'kept' })).toBe(1);
      const names = await app.get(People).publicNames([row._id]);
      expect(names.get(id)).toEqual({ id, name: 'Former contributor' });

      const again = await viaOrcid();
      expect((await again.account()).id).not.toBe(id);
    });

    it("cannot be used to remove somebody else's mail", async () => {
      const browser = await signedIn('p1', { email: 'victim@example.org' });
      await db.model(m.MAIL_MODEL).create({
        key: 'x',
        to: 'victim@example.org',
        template: 't',
        nextAttemptAt: new Date(),
        createdAt: new Date(),
      });
      await browser.write('delete', '/api/account').expect(204);
      expect(await db.model(m.MAIL_MODEL).countDocuments()).toBe(1);
    });
  });

  describe('People', () => {
    it('shows a name and ORCID iD only when the person chose to', async () => {
      const browser = await viaOrcid();
      const { id } = await browser.account();
      const ids = [new Types.ObjectId(id), null, undefined, new Types.ObjectId()];
      const people = app.get(People);
      const before = await people.publicNames(ids);
      expect(before.get(id)).toEqual({ id, name: 'A registered user' });
      expect(before.size).toBe(2);
      await browser.write('patch', '/api/account', { showName: true }).expect(200);
      const after = await people.publicNames(ids);
      expect(after.get(id)).toEqual({ id, name: 'Ada Example', orcid: ORCID });
    });

    it('does not treat an account as an admin because of an edited login', async () => {
      const browser = await signedIn('p2');
      await db
        .model(m.ACCOUNT_MODEL)
        .updateOne(
          { _id: (await browser.account()).id },
          { $set: { 'identities.0.subject': 'the-admin' } },
        );
      expect(await app.get(People).adminIds()).toEqual([]);
    });

    it('finds admins from config', async () => {
      const admin = await signedIn('the-admin');
      await signedIn('p2');
      expect((await app.get(People).adminIds()).map(String)).toEqual([(await admin.account()).id]);
    });
  });

  it('tells the admins of a new account, with the same key for an hour and nothing about it', async () => {
    const browser = await signedIn('p1', { email: 'ada@example.org' });
    const { id } = await browser.account();
    await signedIn('p1');
    await signedIn('p2');
    expect(seams.toAdmins).toHaveLength(2);
    const [first, second] = seams.toAdmins;
    expect(first).toMatchObject({ template: 'account-created', data: {} });
    expect(first!.key).toMatch(/^account-created:\d{4}-\d\d-\d\dT\d\d$/);
    expect(second!.key.slice(0, 16)).toBe(first!.key.slice(0, 16));
    for (const word of [id, 'p1', 'ada@', 'Person'])
      expect(JSON.stringify(seams.toAdmins)).not.toContain(word);
  });

  describe('AccountsAdminService', () => {
    const admin: Actor = { accountId: String(new Types.ObjectId()), isAdmin: true, curatorOf: [] };

    it('finds people by name, email or ORCID iD with the text taken literally', async () => {
      const service = app.get(AccountsAdminService);
      await signedIn('p1', { email: 'ada@example.org' });
      await viaOrcid();
      expect((await service.search({ q: 'person P1' })).items).toMatchObject([
        { name: 'Person p1', email: 'ada@example.org', emailConfirmed: false },
      ]);
      expect((await service.search({ q: ORCID })).total).toBe(1);
      expect((await service.search({ q: '.*' })).total).toBe(0);
      expect((await service.search({ q: '(a+)+$' })).total).toBe(0);
      const page = await service.search({ skip: 1, limit: 1 });
      expect(page).toMatchObject({ total: 2, skip: 1, limit: 1 });
      expect(JSON.stringify(page)).not.toMatch(/hash|subject/i);
    });

    it('filters and sorts, and takes roles from config and from grants that count', async () => {
      const service = app.get(AccountsAdminService);
      const admin = (await (await signedIn('the-admin')).account()).id;
      const curator = (await (await signedIn('p2')).account()).id;
      const orcidOnly = (await (await viaOrcid()).account()).id;
      seams.grants.set(curator, ['J1']);
      seams.grants.set(String(new Types.ObjectId()), ['J1']);
      await accounts().updateOne({ _id: orcidOnly }, { $set: { suspended: true } });
      await accounts().updateOne({ _id: curator }, { $set: { createdAt: new Date(0) } });
      await accounts().updateOne({ _id: admin }, { $set: { lastLoginAt: new Date(0) } });
      await db.model(m.ENTRY_MODEL).create([
        {
          shortid: 'mine',
          uuid: 'mine',
          ownerId: curator,
          workingRevisionId: new Types.ObjectId(),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          shortid: 'discarded',
          uuid: 'discarded',
          ownerId: curator,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);
      const ids = async (query: object) => (await service.search(query)).items.map((i) => i.id);
      expect(await ids({ role: 'admin' })).toEqual([admin]);
      expect(await ids({ role: 'curator' })).toEqual([curator]);
      expect(await ids({ provider: 'orcid' })).toEqual([orcidOnly]);
      expect(await ids({ suspended: true })).toEqual([orcidOnly]);
      expect(await ids({ suspended: false })).toHaveLength(2);
      expect((await ids({ sort: 'newest' }))[2]).toBe(curator);
      expect((await ids({ sort: 'last_login' }))[2]).toBe(admin);
      const { items } = await service.search({ role: 'curator' });
      expect(items[0]).toMatchObject({
        isAdmin: false,
        curatorOf: [{ id: 'J1', name: 'Journal J1' }],
        entries: 1,
        providers: ['keycloak'],
      });
      expect((await service.search({ role: 'admin' })).items[0]).toMatchObject({
        isAdmin: true,
        curatorOf: [],
        entries: 0,
      });
    });

    it('never shows a forged login as an admin, or as the login of the person', async () => {
      const service = app.get(AccountsAdminService);
      const browser = await signedIn('p2');
      const { id, identities } = await browser.account();
      expect(identities).toEqual([
        {
          provider: 'keycloak',
          linkedAt: expect.any(String) as string,
          issuer: issuer.issuer,
          subject: 'p2',
        },
      ]);
      const forged = {
        issuer: issuer.issuer,
        subject: 'the-admin',
        provider: 'orcid',
        linkedAt: new Date(),
        signature: '0'.repeat(64),
      };
      await accounts().updateOne({ _id: id }, { $push: { identities: forged } });
      expect((await service.search({ role: 'admin' })).total).toBe(0);
      const { account, logins } = await service.detail(id);
      expect(account).toMatchObject({ isAdmin: false, providers: ['keycloak'] });
      expect(logins.map((l) => [l.subject, l.valid])).toEqual([
        ['p2', true],
        ['the-admin', false],
      ]);
      expect((await browser.account()).identities).toEqual(identities);
      expect(await browser.actor()).toMatchObject({ isAdmin: false, curatorOf: [] });
      for (const other of ['x', String(new Types.ObjectId())])
        await expect(service.detail(other)).rejects.toThrow('not found');
    });

    it('suspends with a reason, ends sessions and records it', async () => {
      const service = app.get(AccountsAdminService);
      const browser = await signedIn();
      const { id } = await browser.account();
      for (const actor of [
        { ...admin, isAdmin: false },
        { ...admin, viaToken: true },
      ])
        await expect(service.setSuspended(actor, id, true, 'spam')).rejects.toThrow(
          'administrator',
        );
      await expect(service.setSuspended(admin, id, true, ' ')).rejects.toThrow('reason');
      await expect(
        service.setSuspended({ ...admin, accountId: id }, id, true, 'x'),
      ).rejects.toThrow('cannot suspend');
      await expect(service.setSuspended(admin, 'zz', true, 'x')).rejects.toThrow('not found');
      expect(await service.setSuspended(admin, id, true, 'spam')).toMatchObject({
        suspended: true,
      });
      expect((await browser.me()).account).toBeNull();
      expect(seams.audit.at(-1)).toMatchObject({
        stream: `account:${id}`,
        action: 'account.suspended',
        actorRole: 'admin',
        reason: 'spam',
        isPublic: false,
      });
      await service.setSuspended(admin, id, false, 'appeal');
      expect((await (await signedIn()).account()).id).toBe(id);
    });
  });

  it("never puts another person's email, or any hash, in a response", async () => {
    await signedIn('p2', { email: 'secret-address@example.org' });
    const browser = await viaOrcid();
    await browser.write('post', '/api/account/tokens', { name: 'Skill', days: 2 }).expect(201);
    const rows = JSON.stringify([
      await db.model(m.SESSION_MODEL).find().lean(),
      await db.model(m.API_TOKEN_MODEL).find().lean(),
    ]);
    const hashes = rows.match(/[0-9a-f]{64}/g)!;
    expect(hashes.length).toBeGreaterThan(4);
    for (const path of [
      'auth/me',
      'auth/providers',
      'account/claims',
      'account/tokens',
      'account/export',
      'probe',
    ]) {
      const { text } = await browser.get(`/api/${path}`).expect(200);
      expect(text).not.toContain('secret-address');
      for (const hash of hashes) expect(text).not.toContain(hash);
    }
  });
});
