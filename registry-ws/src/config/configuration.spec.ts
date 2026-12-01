import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from './configuration';

function env(over: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const dir = mkdtempSync(join(tmpdir(), 'registry-secrets-'));
  for (const name of ['session_key', 'signing_key', 'oidc_keycloak_secret'])
    writeFileSync(join(dir, name), 'a'.repeat(64));
  writeFileSync(join(dir, 'oidc_orcid_secret'), '');
  return {
    REGISTRY_SECRETS_DIR: dir,
    REGISTRY_DB_URI: 'mongodb://mongo:27017',
    REGISTRY_DB_NAME: 'dome_registry_v3_dev',
    REGISTRY_PUBLIC_ORIGIN: 'http://localhost:8180',
    ...over,
  };
}

describe('configuration', () => {
  it('loads with safe defaults', () => {
    const c = loadConfig(env());
    expect(c.mail.mode).toBe('off');
    expect(c.admins).toEqual([]);
    expect(c.providers).toEqual([]);
  });

  it('reads the mailbox of the admins, and needs none', () => {
    expect(loadConfig(env()).mail.adminMailbox).toBeUndefined();
    const set = env({ REGISTRY_ADMIN_MAILBOX: ' team@example.org ' });
    expect(loadConfig(set).mail.adminMailbox).toBe('team@example.org');
  });

  it('ignores settings meant for the Observatory', () => {
    const c = loadConfig(
      env({ MONGODB_URI: 'mongodb://elsewhere', MONGODB_DB: 'dome_observatory' }),
    );
    expect(c.mongo).toMatchObject({ uri: 'mongodb://mongo:27017', db: 'dome_registry_v3_dev' });
  });

  it.each([
    [{ REGISTRY_DB_NAME: 'dome' }, 'REGISTRY_DB_NAME'],
    [{ REGISTRY_DB_URI: 'mongodb://h/dome' }, 'REGISTRY_DB_URI'],
    [{ REGISTRY_MAIL_MODE: 'live' }, 'live'],
    [{ REGISTRY_ADMIN_MAILBOX: 'a@example.org, b@example.org' }, 'REGISTRY_ADMIN_MAILBOX'],
    [{ REGISTRY_ADMIN_MAILBOX: 'Admins <a@example.org>' }, 'REGISTRY_ADMIN_MAILBOX'],
    [{ REGISTRY_ADMINS: 'someone@example.org' }, 'REGISTRY_ADMINS'],
    [{ REGISTRY_PROVIDERS: 'google' }, 'unknown provider'],
    [{ REGISTRY_PROVIDERS: 'orcid', REGISTRY_ORCID_CLIENT_ID: 'x' }, 'oidc_orcid_secret'],
    [{ REGISTRY_RATE_LIMIT_PER_MINUTE: '0' }, 'REGISTRY_RATE_LIMIT_PER_MINUTE'],
    [{ REGISTRY_PUBLIC_ORIGIN: 'http://localhost/path' }, 'origin only'],
    [{ NODE_ENV: 'production' }, 'https'],
    [{ REGISTRY_SECRETS_DIR: '/nowhere' }, 'session_key'],
  ])('refuses %p', (over, message) => {
    expect(() => loadConfig(env(over))).toThrow(message);
  });

  it('refuses the local test login in production', () => {
    expect(() =>
      loadConfig(
        env({
          NODE_ENV: 'production',
          REGISTRY_PUBLIC_ORIGIN: 'https://registry.example.org',
          REGISTRY_PROVIDERS: 'keycloak',
          REGISTRY_KEYCLOAK_ISSUER: 'http://localhost',
          REGISTRY_KEYCLOAK_CLIENT_ID: 'x',
        }),
      ),
    ).toThrow('local test login');
  });
});
