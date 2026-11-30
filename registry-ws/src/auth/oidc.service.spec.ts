import { Logger } from '@nestjs/common';
import { OidcService } from './oidc.service';
import { FakeIssuer } from './testing/fake-issuer';
import { ORIGIN, providerAt, testConfig } from './testing/test-config';

describe('OidcService', () => {
  let issuer: FakeIssuer;
  beforeAll(async () => {
    Logger.overrideLogger(false);
    issuer = await new FakeIssuer().start();
  });
  afterEach(() => issuer.reset());
  afterAll(() => issuer.stop());

  const setup = (over = {}, config = {}) => {
    const provider = providerAt(issuer, over);
    return { provider, oidc: new OidcService(testConfig({ providers: [provider], ...config })) };
  };
  const login = async (over = {}, claims: object = {}, config = {}) => {
    const { provider, oidc } = setup(over, config);
    const { url, checks } = await oidc.start(provider);
    const back = issuer.approve(url, { sub: 'p1', ...claims });
    return { provider, oidc, url, checks, back };
  };
  const attempt = async (over = {}, claims: object = {}, config = {}) => {
    const { provider, oidc, checks, back } = await login(over, claims, config);
    return oidc.finish(provider, back.search, checks);
  };

  it('sends state, nonce, S256 and a redirect built from the configured origin', async () => {
    const { url, checks } = await login();
    const p = new URL(url).searchParams;
    expect(Object.fromEntries(p)).toMatchObject({
      response_type: 'code',
      redirect_uri: `${ORIGIN}/api/auth/callback/keycloak`,
      state: checks.state,
      nonce: checks.nonce,
      code_challenge_method: 'S256',
    });
    expect(p.get('code_challenge')).not.toBe(checks.verifier);
  });

  it('leaves PKCE out where the provider does not offer it', async () => {
    const { url, checks } = await login({ id: 'orcid', pkce: false, scopes: 'openid' });
    expect(url).not.toContain('code_challenge');
    expect(checks.verifier).toBeUndefined();
  });

  it('returns the issuer and subject from a checked token', async () => {
    const { identity, profile } = await attempt({}, { name: ' Ada Example ' });
    expect(identity).toEqual({ issuer: issuer.issuer, subject: 'p1', provider: 'keycloak' });
    expect(await profile()).toEqual({ name: 'Ada Example', email: undefined });
  });

  it('asks user info for a name that is missing from the token, for the same person only', async () => {
    const first = await attempt();
    issuer.userInfo = { sub: 'p1', given_name: 'Ada', family_name: 'Example' };
    expect((await first.profile()).name).toBe('Ada Example');
    const second = await attempt();
    issuer.userInfo = { sub: 'someone-else', name: 'Mallory' };
    expect((await second.profile()).name).toBeUndefined();
  });

  it.each<[string, (c: Record<string, unknown>) => Record<string, unknown>]>([
    ['a wrong nonce', (c) => ({ ...c, nonce: 'other' })],
    ['no nonce', (c) => ({ ...c, nonce: undefined })],
    ['another audience', (c) => ({ ...c, aud: 'other-client' })],
    ['another issuer', (c) => ({ ...c, iss: 'https://evil.example.org' })],
    ['an expired token', (c) => ({ ...c, exp: 1_000_000_000 })],
    ['no subject', (c) => ({ ...c, sub: undefined })],
  ])('refuses %s', async (_, tamper) => {
    issuer.tamper = tamper;
    await expect(attempt()).rejects.toMatchObject({ code: 'login_failed' });
  });

  it.each(['none', 'wrong-key'] as const)('refuses a token signed with %s', async (algorithm) => {
    issuer.algorithm = algorithm;
    await expect(attempt()).rejects.toMatchObject({ code: 'login_failed' });
  });

  it('refuses another state, another verifier and a used code', async () => {
    const a = await login();
    await expect(
      a.oidc.finish(a.provider, a.back.search, { ...a.checks, state: 'other' }),
    ).rejects.toMatchObject({ code: 'login_failed' });
    const b = await login();
    await expect(
      b.oidc.finish(b.provider, b.back.search, { ...b.checks, verifier: 'v'.repeat(43) }),
    ).rejects.toMatchObject({ code: 'login_failed' });
    const c = await login();
    await c.oidc.finish(c.provider, c.back.search, c.checks);
    await expect(c.oidc.finish(c.provider, c.back.search, c.checks)).rejects.toMatchObject({
      code: 'login_failed',
    });
  });

  it('says when the person cancelled', async () => {
    const { oidc, provider, checks } = await login();
    await expect(
      oidc.finish(provider, `?error=access_denied&state=${checks.state}`, checks),
    ).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('counts an ORCID iD only from ORCID itself', async () => {
    const orcid = '0000-0002-1825-0097';
    const proxy = await attempt({ id: 'eosc' }, { eduperson_orcid: orcid, orcid });
    expect(proxy.identity.orcid).toBeUndefined();
    const direct = await attempt({ id: 'orcid', pkce: false }, { sub: orcid });
    expect(direct.identity.orcid).toBe(orcid);
    await expect(attempt({ id: 'orcid', pkce: false }, { sub: 'x' })).rejects.toMatchObject({
      code: 'login_failed',
    });
  });

  it('works while a provider is down, and again once it is back', async () => {
    const { provider, oidc } = setup();
    issuer.down = true;
    await expect(oidc.start(provider)).rejects.toMatchObject({ code: 'provider_unavailable' });
    issuer.down = false;
    await expect(oidc.start(provider)).resolves.toBeDefined();
  });

  it('reads the provider settings once', async () => {
    const { provider, oidc } = setup();
    issuer.requests = [];
    await Promise.all([oidc.start(provider), oidc.start(provider)]);
    await oidc.start(provider);
    expect(issuer.requests.filter((r) => r.includes('well-known'))).toHaveLength(1);
  });

  it('uses the internal address locally and never in production', async () => {
    // Nothing listens at the public address, as inside Docker.
    const outside = 'http://127.0.0.1:1';
    const provider = providerAt(issuer, { issuer: outside, internalOrigin: issuer.issuer });
    const inside = issuer.issuer;
    issuer.issuer = outside;
    try {
      issuer.requests = [];
      const oidc = new OidcService(testConfig({ providers: [provider] }));
      const { url, checks } = await oidc.start(provider);
      expect(url).toContain(`${outside}/authorize`);
      const back = issuer.approve(url, { sub: 'p1', name: 'Ada' });
      const { identity } = await oidc.finish(provider, back.search, checks);
      expect(identity.issuer).toBe(outside);
      const live = new OidcService(testConfig({ providers: [provider], production: true }));
      await expect(live.start(provider)).rejects.toMatchObject({ code: 'provider_unavailable' });
    } finally {
      issuer.issuer = inside;
    }
  });
});
