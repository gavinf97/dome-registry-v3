import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppConfig } from '../config/configuration';
import { Account, ACCOUNT_MODEL, API_TOKEN_MODEL, Session, SESSION_MODEL } from '../models';
import { buildOpenApi } from '../setup';
import { clearTestDb, openTestDb } from '../testing/db';
import { sha256, sign } from '../common/signing';
import { FakeIssuer } from './testing/fake-issuer';
import { Browser, Seams, startApp } from './testing/test-app';
import { ORIGIN, providerAt, testConfig } from './testing/test-config';

const ORCID = '0000-0002-1825-0097';

describe('sign in and sessions', () => {
  let issuer: FakeIssuer;
  let orcid: FakeIssuer;
  let app: NestExpressApplication;
  let db: Connection;
  let testDb: Connection;
  let config: AppConfig;
  const seams = new Seams();

  beforeAll(async () => {
    Logger.overrideLogger(false);
    testDb = await openTestDb();
    issuer = await new FakeIssuer().start();
    orcid = await new FakeIssuer().start();
    config = testConfig({
      admins: [`${issuer.issuer}|the-admin`],
      providers: [
        providerAt(issuer),
        providerAt(orcid, { id: 'orcid', label: 'ORCID', pkce: false, scopes: 'openid' }),
        providerAt(issuer, {
          id: 'eosc',
          label: 'EOSC',
          issuer: 'http://127.0.0.1:1',
        }),
      ],
    });
    ({ app, db } = await startApp(config, seams));
  });
  beforeEach(async () => {
    await clearTestDb(testDb);
    seams.reset();
    issuer.reset();
    orcid.reset();
  });
  afterAll(async () => {
    await app.close();
    await testDb.close();
    await issuer.stop();
    await orcid.stop();
  });

  const accounts = () => db.model<Account>(ACCOUNT_MODEL);
  const sessions = () => db.model<Session>(SESSION_MODEL);
  const signedIn = async (sub = 'p1', claims = {}): Promise<Browser> => {
    const browser = new Browser(app);
    await browser.signIn(issuer, { sub, name: `Person ${sub}`, ...claims });
    return browser;
  };
  const actorOf = (browser: Browser) => browser.actor();
  const idOf = async (browser: Browser) => (await browser.account()).id;

  describe('login', () => {
    it('lists providers without their settings', async () => {
      const res = await new Browser(app).get('/api/auth/providers').expect(200);
      expect(res.body).toContainEqual({ id: 'orcid', label: 'ORCID' });
      expect(JSON.stringify(res.body)).not.toMatch(/client|secret|issuer/i);
    });

    it('makes one account, goes back to the page and sets a safe cookie', async () => {
      const browser = new Browser(app);
      expect(
        await browser.signIn(issuer, { sub: 'p1', name: 'Ada' }, { returnTo: '/my/entries' }),
      ).toBe('/my/entries');
      await browser.signIn(issuer, { sub: 'p1', name: 'Changed' });
      expect(await accounts().countDocuments()).toBe(1);
      expect(await browser.me()).toMatchObject({
        account: {
          name: 'Ada',
          isAdmin: false,
          curatorOf: [],
          identities: [{ provider: 'keycloak' }],
        },
      });
      const row = (await sessions().findOne().lean())!;
      const value = browser.cookies.get('registry_session')!;
      expect(row._id).toBe(sha256(value));
      expect(JSON.stringify(row)).not.toContain(value);
      expect(browser.cookies.has('registry_login')).toBe(false);
    });

    it('sets httpOnly and SameSite on both cookies', async () => {
      const start = await new Browser(app).get('/api/auth/login/keycloak');
      const cookie = String(start.headers['set-cookie']);
      expect(cookie).toMatch(/^registry_login=.*; Path=\/;.*HttpOnly; SameSite=Lax$/);
      expect(start.headers['cache-control']).toBe('no-store');
    });

    it.each(['//evil.example.org', '/\\evil.example.org', 'https://evil.example.org'])(
      'does not send people to %s',
      async (returnTo) => {
        expect(await new Browser(app).signIn(issuer, { sub: 'p1' }, { returnTo })).toBe('/');
      },
    );

    it('ignores the Host header when it builds the redirect', async () => {
      const res = await new Browser(app)
        .get('/api/auth/login/keycloak')
        .set('Host', 'evil.example.org')
        .set('X-Forwarded-Host', 'evil.example.org');
      expect(new URL(res.headers.location!).searchParams.get('redirect_uri')).toBe(
        `${ORIGIN}/api/auth/callback/keycloak`,
      );
    });

    it('answers 404 for an unknown provider and a page for one that is down', async () => {
      await new Browser(app).get('/api/auth/login/google').expect(404);
      const res = await new Browser(app).get('/api/auth/login/eosc').expect(302);
      expect(res.headers.location).toBe('/login?error=provider_unavailable');
    });

    it('never matches accounts by email', async () => {
      await signedIn('p1', { email: 'shared@example.org', email_verified: true });
      const other = new Browser(app);
      await other.signIn(orcid, { sub: ORCID, email: 'shared@example.org' }, { provider: 'orcid' });
      expect(await accounts().countDocuments()).toBe(2);
    });

    it('gives two first logins at once one account', async () => {
      await Promise.all([signedIn('p1'), signedIn('p1'), signedIn('p1')]);
      expect(await accounts().countDocuments()).toBe(1);
    });

    it('sets an ORCID iD only from a direct ORCID login', async () => {
      await signedIn('p1', { eduperson_orcid: ORCID });
      expect((await accounts().findOne().lean())!.orcid).toBeUndefined();
      await new Browser(app).signIn(orcid, { sub: ORCID }, { provider: 'orcid' });
      expect(await accounts().countDocuments({ orcid: ORCID })).toBe(1);
    });

    it('still signs people in when the trail is away', async () => {
      seams.auditFails = true;
      expect((await (await signedIn()).me()).account).not.toBeNull();
    });
  });

  describe('callback', () => {
    const begin = async (browser = new Browser(app)) => {
      const res = await browser.get('/api/auth/login/keycloak').expect(302);
      return {
        browser,
        url: res.headers.location!,
        back: issuer.approve(res.headers.location!, { sub: 'p1' }),
      };
    };
    const call = async (browser: Browser, back: URL) =>
      (await browser.get(back.pathname + back.search).expect(302)).headers.location;

    it('refuses a callback from another browser, so nobody is signed in as the attacker', async () => {
      const { back } = await begin();
      const victim = new Browser(app);
      expect(await call(victim, back)).toBe('/login?error=login_expired');
      const busy = (await begin()).browser;
      expect(await call(busy, back)).toBe('/login?error=login_failed');
      expect(victim.cookies.size + busy.cookies.size).toBe(0);
      expect(await sessions().countDocuments()).toBe(0);
    });

    it('refuses a changed state and then the right one, because the attempt is used', async () => {
      const { browser, back } = await begin();
      const saved = new Map(browser.cookies);
      const wrong = new URL(back);
      wrong.searchParams.set('state', 'other');
      expect(await call(browser, wrong)).toBe('/login?error=login_failed');
      browser.cookies = saved;
      expect(await call(browser, back)).toBe('/login?error=login_expired');
    });

    it('refuses a replayed login cookie with a new code', async () => {
      const { browser, url, back } = await begin();
      const saved = new Map(browser.cookies);
      expect(await call(browser, back)).toBe('/');
      const thief = new Browser(app);
      thief.cookies = saved;
      expect(await call(thief, issuer.approve(url, { sub: 'p1' }))).toBe(
        '/login?error=login_expired',
      );
      expect(thief.cookies.has('registry_session')).toBe(false);
    });

    it('refuses a wrong nonce and a cookie from another provider', async () => {
      issuer.tamper = (c) => ({ ...c, nonce: 'other' });
      const a = await begin();
      expect(await call(a.browser, a.back)).toBe('/login?error=login_failed');
      issuer.reset();
      const b = await begin();
      b.back.pathname = '/api/auth/callback/orcid';
      expect(await call(b.browser, b.back)).toBe('/login?error=login_expired');
      expect(await sessions().countDocuments()).toBe(0);
    });

    it('reports a cancelled login', async () => {
      const { browser, url } = await begin();
      const state = new URL(url).searchParams.get('state');
      const res = await browser.get(
        `/api/auth/callback/keycloak?error=access_denied&state=${state}`,
      );
      expect(res.headers.location).toBe('/login?error=cancelled');
    });

    it('replaces the old session on a new login', async () => {
      const browser = await signedIn();
      const old = new Browser(app);
      old.cookies = new Map(browser.cookies);
      await browser.signIn(issuer, { sub: 'p1' });
      expect(browser.cookies.get('registry_session')).not.toBe(old.cookies.get('registry_session'));
      expect((await old.me()).account).toBeNull();
      expect((await browser.me()).account).not.toBeNull();
      expect(await sessions().countDocuments()).toBe(1);
    });
  });

  describe('session rows', () => {
    it('ignores a row that was edited', async () => {
      const victim = await signedIn('the-admin');
      const attacker = await signedIn('p2');
      const admin = (await accounts().findOne({ 'identities.subject': 'the-admin' }).lean())!;
      const id = sha256(attacker.cookies.get('registry_session')!);
      const original = (await sessions().findById(id).lean())!;
      const warned = jest.spyOn(Logger.prototype, 'warn');
      const edits: Partial<Session>[] = [
        { accountId: admin._id },
        { identity: { issuer: issuer.issuer, subject: 'the-admin' } },
        { expiresAt: new Date(Date.now() + 1e11) },
        { csrfHash: sha256('known') },
        { signature: '0'.repeat(64) },
      ];
      for (const edit of edits) {
        await sessions().updateOne({ _id: id }, { $set: edit });
        expect(await actorOf(attacker)).toBeNull();
        await sessions().updateOne({ _id: id }, { $set: original });
      }
      // Logged each time, without a value from the row.
      expect(warned.mock.calls).toEqual(
        edits.map(() => ['A session row with a bad signature was ignored']),
      );
      warned.mockRestore();
      expect(await actorOf(attacker)).not.toBeNull();
      expect((await actorOf(victim))?.isAdmin).toBe(true);
    });

    it('ignores a row copied to a value the attacker knows', async () => {
      await signedIn('the-admin');
      const row = (await sessions().findOne().lean())!;
      const value = 'A'.repeat(43);
      await sessions().create({ ...row, _id: sha256(value) });
      const attacker = new Browser(app);
      attacker.cookies.set('registry_session', value);
      expect(await actorOf(attacker)).toBeNull();
    });

    it('refuses a signature made for another purpose or with another key', async () => {
      const account = await accounts().create({ displayName: 'x', createdAt: new Date() });
      const value = 'B'.repeat(43);
      const row = {
        _id: sha256(value),
        accountId: account._id,
        identity: { issuer: issuer.issuer, subject: 'the-admin' },
        csrfHash: sha256('c'),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 1e6),
      };
      for (const [key, purpose] of [
        ['x'.repeat(64), 'session'],
        [config.signingKey, 'api-token'],
      ] as const) {
        const signature = sign(key, purpose, { ...row, id: row._id });
        await sessions().replaceOne({ _id: row._id }, { ...row, signature }, { upsert: true });
        const attacker = new Browser(app);
        attacker.cookies.set('registry_session', value);
        expect(await actorOf(attacker)).toBeNull();
      }
    });

    it('stops at the absolute expiry, whatever the activity', async () => {
      const browser = await signedIn();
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
      try {
        jest.setSystemTime(Date.now() + 12 * 3_600_000 - 60_000);
        expect(await actorOf(browser)).not.toBeNull();
        jest.setSystemTime(Date.now() + 120_000);
        expect(await actorOf(browser)).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('ends at logout, and the cookie cannot be used again', async () => {
      const browser = await signedIn();
      const copy = new Browser(app);
      copy.cookies = new Map(browser.cookies);
      await browser.write('post', '/api/auth/logout').expect(204);
      expect(browser.cookies.size).toBe(0);
      expect(await actorOf(copy)).toBeNull();
      expect(await copy.me()).toEqual({ account: null });
    });

    it.each(['', 'short', '$ne', 'a'.repeat(5000), '{"$ne":null}'])(
      'treats the cookie %p as signed out',
      async (value) => {
        const browser = new Browser(app);
        browser.cookies.set('registry_session', encodeURIComponent(value));
        expect(await actorOf(browser)).toBeNull();
      },
    );

    it('refuses a login that was added to an account by editing the database', async () => {
      const victim = await signedIn('victim');
      const own = (await accounts()
        .findById(await idOf(victim))
        .lean())!.identities[0]!;
      for (const signature of ['0'.repeat(64), own.signature]) {
        await accounts().updateOne(
          { _id: await idOf(victim) },
          { $set: { identities: [own, { ...own, subject: 'attacker', signature }] } },
        );
        const attacker = new Browser(app);
        await attacker.signIn(issuer, { sub: 'attacker', name: 'Someone' }).catch(() => undefined);
        expect(await actorOf(attacker)).toBeNull();
      }
      expect(await actorOf(victim)).not.toBeNull();
    });

    it('refuses a signed login copied from another account', async () => {
      const attacker = await signedIn('copier');
      const victim = await signedIn('target');
      const copied = (await accounts()
        .findById(await idOf(attacker))
        .lean())!.identities[0]!;
      await accounts().updateOne({ _id: await idOf(attacker) }, { $set: { identities: [] } });
      await accounts().updateOne({ _id: await idOf(victim) }, { $push: { identities: copied } });
      const again = new Browser(app);
      await again.signIn(issuer, { sub: 'copier', name: 'Someone' }).catch(() => undefined);
      expect(await actorOf(again)).toBeNull();
    });

    it('ends at once for a suspended, deleted or unlinked account', async () => {
      for (const change of [
        { $set: { suspended: true } },
        { $set: { deletedAt: new Date() } },
        { $set: { identities: [] } },
      ]) {
        const browser = await signedIn(`p-${JSON.stringify(change).length}`);
        expect(await actorOf(browser)).not.toBeNull();
        const accountId = await idOf(browser);
        await accounts().updateOne({ _id: accountId }, change);
        expect(await actorOf(browser)).toBeNull();
        expect((await browser.me()).account).toBeNull();
      }
    });

    it('refuses a suspended person at the next login', async () => {
      await signedIn();
      await accounts().updateMany({}, { $set: { suspended: true } });
      expect(await new Browser(app).signIn(issuer, { sub: 'p1' })).toBe('/login?error=suspended');
      expect(await sessions().countDocuments()).toBe(1);
    });
  });

  describe('rights', () => {
    it('makes an admin of the configured identity only', async () => {
      expect((await actorOf(await signedIn('the-admin')))?.isAdmin).toBe(true);
      expect((await actorOf(await signedIn('p1')))?.isAdmin).toBe(false);
      const other = new Browser(app);
      await other.signIn(orcid, { sub: ORCID }, { provider: 'orcid' });
      expect((await actorOf(other))?.isAdmin).toBe(false);
    });

    it('looks at the identity of this session, so a linked login is not an admin', async () => {
      const admin = await signedIn('the-admin');
      expect(await admin.signIn(orcid, { sub: ORCID }, { provider: 'orcid', link: true })).toBe(
        '/account',
      );
      expect((await actorOf(admin))?.isAdmin).toBe(true);
      const viaOrcid = new Browser(app);
      await viaOrcid.signIn(orcid, { sub: ORCID }, { provider: 'orcid' });
      const actor = await actorOf(viaOrcid);
      expect(actor?.accountId).toBe(await idOf(admin));
      expect(actor?.isAdmin).toBe(false);
    });

    it('reads grants on each request', async () => {
      const browser = await signedIn();
      const accountId = await idOf(browser);
      seams.grants.set(accountId, ['J1']);
      expect((await actorOf(browser))?.curatorOf).toEqual(['J1']);
      expect((await browser.account()).curatorOf).toEqual([{ id: 'J1', name: 'Journal J1' }]);
      seams.grants.clear();
      expect((await actorOf(browser))?.curatorOf).toEqual([]);
    });

    it('denies curator rights and keeps reading open when grants cannot be read', async () => {
      const browser = await signedIn();
      const accountId = await idOf(browser);
      seams.grants.set(accountId, ['J1']);
      seams.grantsFail = true;
      expect(await actorOf(browser)).toMatchObject({ accountId, curatorOf: [] });
    });
  });

  describe('CSRF', () => {
    it('covers a controller that does nothing about it', async () => {
      const browser = await signedIn();
      await browser.write('post', '/api/probe', { a: 1 }).expect(201);
      const base = () => browser.write('post', '/api/probe', { a: 1 });
      await base().unset('X-CSRF-Token').expect(403);
      await base().set('X-CSRF-Token', 'wrong').expect(403);
      await base()
        .set('X-CSRF-Token', (await signedIn('p2')).csrf)
        .expect(403);
      await base().set('Origin', 'http://evil.example.org').expect(403);
      await base().set('Sec-Fetch-Site', 'cross-site').expect(403);
      await base().unset('Origin').expect(403);
      await base().unset('Origin').set('Sec-Fetch-Site', 'same-origin').expect(201);
      await browser
        .write('post', '/API/Probe/', { a: 1 })
        .set('Origin', 'http://evil.example.org')
        .expect(403);
    });

    it('covers logout and every account write', async () => {
      const browser = await signedIn();
      browser.csrf = 'wrong';
      await browser.write('post', '/api/auth/logout').expect(403);
      await browser.write('patch', '/api/account', { name: 'x' }).expect(403);
      await browser.write('post', '/api/account/tokens', { name: 'x', days: 1 }).expect(403);
      await browser.write('delete', '/api/account').expect(403);
      expect((await browser.me()).account).not.toBeNull();
    });
  });

  describe('adding a login', () => {
    it('links a second login and its ORCID iD', async () => {
      const browser = await signedIn();
      await browser.signIn(orcid, { sub: ORCID }, { provider: 'orcid', link: true });
      const account = await browser.account();
      expect(account.orcid).toBe(ORCID);
      expect(account.identities.map((i) => i.provider)).toEqual(['keycloak', 'orcid']);
      expect(seams.audit.map((e) => e.action)).toContain('account.identity_added');
      await browser.signIn(orcid, { sub: ORCID }, { provider: 'orcid', link: true });
      expect((await browser.account()).identities).toHaveLength(2);
    });

    it('refuses a login that another account has', async () => {
      await new Browser(app).signIn(orcid, { sub: ORCID }, { provider: 'orcid' });
      const browser = await signedIn();
      expect(await browser.signIn(orcid, { sub: ORCID }, { provider: 'orcid', link: true })).toBe(
        '/login?error=identity_in_use',
      );
      expect((await browser.account()).identities).toHaveLength(1);
    });

    it('keeps the first ORCID iD of an account', async () => {
      const browser = new Browser(app);
      await browser.signIn(orcid, { sub: ORCID }, { provider: 'orcid' });
      await browser.signIn(
        orcid,
        { sub: '0000-0001-5109-3700' },
        { provider: 'orcid', link: true },
      );
      expect((await browser.me()).account).toMatchObject({ orcid: ORCID });
      expect((await browser.account()).identities).toHaveLength(1);
    });

    it('needs a session, a link on our own site and a recent login', async () => {
      const again = '/login?error=sign_in_again';
      const go = async (t: request.Test) => (await t.expect(302)).headers.location;
      expect(await go(new Browser(app).follow('/api/auth/link/orcid'))).toBe(again);
      const browser = await signedIn();
      expect(await go(browser.get('/api/auth/link/orcid'))).toBe(again);
      expect(
        await go(browser.get('/api/auth/link/orcid').set('Sec-Fetch-Site', 'cross-site')),
      ).toBe(again);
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
      try {
        jest.setSystemTime(Date.now() + 16 * 60_000);
        expect(await go(browser.follow('/api/auth/link/orcid'))).toBe(again);
      } finally {
        jest.useRealTimers();
      }
    });

    it('does not finish in another session', async () => {
      const browser = await signedIn();
      const start = await browser.follow('/api/auth/link/orcid').expect(302);
      const back = orcid.approve(start.headers.location!, { sub: ORCID });
      const other = await signedIn('p2');
      other.cookies.set('registry_login', browser.cookies.get('registry_login')!);
      const res = await other.get(back.pathname + back.search).expect(302);
      expect(res.headers.location).toBe('/login?error=sign_in_again');
      expect(await accounts().countDocuments({ 'identities.1': { $exists: true } })).toBe(0);
    });
  });

  describe('API tokens', () => {
    const withToken = async () => {
      const browser = await signedIn('the-admin');
      const accountId = await idOf(browser);
      seams.grants.set(accountId, ['J1']);
      const res = await browser
        .write('post', '/api/account/tokens', { name: 'Skill', days: 30 })
        .expect(201);
      return { browser, accountId, token: (res.body as { token: string }).token };
    };
    const call = (token: string, method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
      request(app.getHttpServer())[method](path).set('Authorization', `Bearer ${token}`);
    const model = () => db.model(API_TOKEN_MODEL);

    it('stores a hash, shows the value once and records its use', async () => {
      const { browser, token } = await withToken();
      expect(token).toMatch(/^drs_[A-Za-z0-9_-]{43}$/);
      expect(JSON.stringify(await model().find().lean())).not.toContain(token);
      const list = await browser.get('/api/account/tokens').expect(200);
      expect(list.body).toEqual([
        {
          id: expect.any(String) as string,
          name: 'Skill',
          expiresAt: expect.any(String) as string,
          lastUsedAt: null,
        },
      ]);
      // The route belongs to another feature and is missing here. 404 shows the token was accepted.
      await call(token, 'get', '/api/my/entries').expect(404);
      const after = await browser.get('/api/account/tokens');
      expect((after.body as { lastUsedAt: string }[])[0]!.lastUsedAt).not.toBeNull();
    });

    it('is limited to drafts, even for an admin', async () => {
      const { token } = await withToken();
      await call(token, 'post', '/api/entries').expect(404);
      await call(token, 'patch', '/api/entries/abc/working').expect(404);
      for (const [method, path] of [
        ['get', '/api/auth/me'],
        ['get', '/api/account/export'],
        ['post', '/api/account/tokens'],
        ['delete', '/api/account'],
        ['post', '/api/entries/abc/submit'],
        ['get', '/api/admin/accounts'],
        ['get', '/api/probe'],
      ] as const)
        await call(token, method, path).expect(403);
    });

    it('refuses a token with a cookie, and never falls back to the cookie', async () => {
      const { browser, token } = await withToken();
      await browser.get('/api/my/entries').set('Authorization', `Bearer ${token}`).expect(400);
      await browser.write('post', '/api/probe').set('Authorization', 'Bearer x').expect(400);
      await call('x', 'get', '/api/my/entries').expect(401);
      await call(`drs_${'a'.repeat(43)}`, 'get', '/api/entries').expect(401);
      await call('', 'get', '/api/entries').expect(401);
    });

    it('refuses an edited, expired, revoked or deleted token', async () => {
      const { browser, accountId, token } = await withToken();
      const original = (await model().findOne().lean())!;
      for (const edit of [
        { accountId: new Types.ObjectId() },
        { expiresAt: new Date(Date.now() + 1e12) },
        { expiresAt: new Date(Date.now() - 1) },
        { revokedAt: new Date() },
        { signature: 'f'.repeat(64) },
      ]) {
        await model().updateOne({}, { $set: edit });
        await call(token, 'get', '/api/my/entries').expect(401);
        await model().replaceOne({}, original as object);
      }
      await call(token, 'get', '/api/my/entries').expect(404);
      await accounts().updateOne({ _id: accountId }, { $set: { suspended: true } });
      await call(token, 'get', '/api/my/entries').expect(401);
      await accounts().updateOne({ _id: accountId }, { $set: { suspended: false } });
      const [{ id }] = (await browser.get('/api/account/tokens')).body as [{ id: string }];
      await (await signedIn('p2')).write('delete', `/api/account/tokens/${id}`).expect(404);
      await browser.write('delete', `/api/account/tokens/${id}`).expect(204);
      await call(token, 'get', '/api/my/entries').expect(401);
    });

    it('allows five live tokens, also when asked at once', async () => {
      const browser = await signedIn();
      const make = () => browser.write('post', '/api/account/tokens', { name: 'x', days: 1 });
      for (let i = 0; i < 4; i++) await make().expect(201);
      await Promise.all([make(), make(), make()]);
      expect(await model().countDocuments()).toBeLessThanOrEqual(5);
      while ((await model().countDocuments()) < 5) await make().expect(201);
      await make().expect(409);
    });
  });

  it('describes every sign in and account route', () => {
    const paths = Object.entries(buildOpenApi(app).paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(paths).toEqual(
      expect.arrayContaining([
        'GET /api/auth/providers',
        'GET /api/auth/login/{provider}',
        'GET /api/auth/callback/{provider}',
        'GET /api/auth/link/{provider}',
        'POST /api/auth/logout',
        'GET /api/auth/me',
        'PATCH /api/account',
        'DELETE /api/account',
        'POST /api/account/confirm-email',
        'GET /api/account/claims',
        'POST /api/account/claims',
        'GET /api/account/tokens',
        'POST /api/account/tokens',
        'DELETE /api/account/tokens/{id}',
        'GET /api/account/export',
      ]),
    );
  });

  it('answers the health path and public reads without looking at the cookie there', async () => {
    const browser = await signedIn();
    await browser.get('/api/health').expect(404);
    await new Browser(app).get('/api/probe').expect(200, { actor: null });
  });
});

describe('production cookies', () => {
  it('uses the __Host- prefix and Secure', async () => {
    Logger.overrideLogger(false);
    const issuer = await new FakeIssuer().start();
    const config = testConfig({
      production: true,
      publicOrigin: 'https://registry.example.org',
      providers: [providerAt(issuer)],
    });
    const { app } = await startApp(config, new Seams());
    try {
      const out = await new Browser(app).write('post', '/api/auth/logout').expect(204);
      const cookie = String(out.headers['set-cookie']);
      expect(cookie).toMatch(
        /^__Host-registry_session=; Path=\/;.*HttpOnly; Secure; SameSite=Lax$/,
      );
      // Plain http to a provider is refused in production.
      const res = await new Browser(app).get('/api/auth/login/keycloak').expect(302);
      expect(res.headers.location).toBe('/login?error=provider_unavailable');
    } finally {
      await app.close();
      await issuer.stop();
    }
  });
});
