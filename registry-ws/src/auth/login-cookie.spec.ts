import { LoginState, openLogin, sealLogin, UsedLogins } from './login-cookie';

const KEY = 's'.repeat(64);
const state = (over: Partial<LoginState> = {}): LoginState => ({
  id: 'a1',
  provider: 'orcid',
  state: 'state-value',
  nonce: 'nonce-value',
  verifier: 'verifier-value',
  returnTo: '/my/entries',
  expires: Date.now() + 60_000,
  ...over,
});

describe('login cookie', () => {
  it('opens what it sealed and shows nothing to the browser', () => {
    const sealed = sealLogin(KEY, state());
    expect(openLogin(KEY, sealed)).toMatchObject({ nonce: 'nonce-value', returnTo: '/my/entries' });
    expect(Buffer.from(sealed, 'base64url').toString('latin1')).not.toContain('nonce-value');
    expect(sealLogin(KEY, state())).not.toBe(sealed);
  });

  it('refuses another key, any changed byte and an expired attempt', () => {
    const sealed = sealLogin(KEY, state());
    expect(openLogin('x'.repeat(64), sealed)).toBeNull();
    const raw = Buffer.from(sealed, 'base64url');
    for (let i = 0; i < raw.length; i += 7) {
      const copy = Buffer.from(raw);
      copy[i] = copy[i]! ^ 1;
      expect(openLogin(KEY, copy.toString('base64url'))).toBeNull();
    }
    expect(openLogin(KEY, sealLogin(KEY, state({ expires: Date.now() - 1 })))).toBeNull();
  });

  it.each([undefined, null, '', 'abc', 'a'.repeat(5000), {}])('refuses %p', (value) => {
    expect(openLogin(KEY, value)).toBeNull();
  });

  it('lets an attempt be used once', () => {
    const used = new UsedLogins();
    expect(used.take('a', 100, 1)).toBe(true);
    expect(used.take('a', 100, 2)).toBe(false);
    expect(used.take('b', 100, 2)).toBe(true);
  });
});
