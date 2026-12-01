import { assertAllowedDatabase, assertSafeUri } from '../database/database-name';
import { isSingleAddress } from '../mail/text';
import { readSecret, requireSecret } from './secret-file';

export interface ProviderConfig {
  id: 'keycloak' | 'orcid' | 'lslogin' | 'eosc';
  label: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  pkce: boolean;
  /** Local development only: where the API reaches the issuer inside Docker. */
  internalOrigin?: string;
}

export interface AppConfig {
  production: boolean;
  port: number;
  publicOrigin: string;
  mongo: { uri: string; db: string; maxTimeMs: number };
  sessionKey: string;
  signingKey: string;
  sessionHours: number;
  /** "issuer|subject" pairs. The only source of admin rights. */
  admins: readonly string[];
  providers: readonly ProviderConfig[];
  rateLimitPerMinute: number;
  copilot: {
    url?: string;
    sharedKey?: string;
    /** Signs the address of a run for model-relay. Without it only known hosts are called. */
    relayKey?: string;
    dailyRunsPerUser: number;
    dailySpendCapUsd: number;
  };
  mail: {
    mode: 'off' | 'allowlist' | 'live';
    host?: string;
    port: number;
    user?: string;
    password?: string;
    from: string;
    allowlist: readonly string[];
    /** Gets the alerts for admins, beside each admin's own confirmed address. */
    adminMailbox?: string;
  };
}

type Env = Record<string, string | undefined>;

const PROVIDERS: Record<
  ProviderConfig['id'],
  { label: string; issuer?: string; scopes: string; pkce: boolean }
> = {
  keycloak: { label: 'Local test login', scopes: 'openid profile email', pkce: true },
  orcid: { label: 'ORCID', issuer: 'https://orcid.org', scopes: 'openid', pkce: false },
  lslogin: {
    label: 'Life Science Login',
    issuer: 'https://login.aai.lifescience-ri.eu/oidc/',
    scopes: 'openid profile email',
    pkce: true,
  },
  eosc: {
    label: 'EOSC',
    issuer: 'https://proxy.aai.open-science-cloud.ec.europa.eu',
    scopes: 'openid profile email voperson_id',
    pkce: true,
  },
};

function int(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  return value;
}

function need(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const list = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

function origin(env: Env, name: string, production: boolean): string {
  const url = new URL(need(env, name));
  if (url.origin !== url.href.replace(/\/$/, '')) throw new Error(`${name} must be an origin only`);
  if (production && url.protocol !== 'https:') throw new Error(`${name} must use https`);
  return url.origin;
}

function mailbox(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  if (!value) return undefined;
  if (!isSingleAddress(value)) throw new Error(`${name} must be one email address`);
  return value;
}

/** Reads and checks every setting once at boot. Error messages name the setting and never its value. */
export function loadConfig(env: Env = process.env): AppConfig {
  const production = env.NODE_ENV === 'production' && env.REGISTRY_STAGE !== 'local';
  const secrets = env.REGISTRY_SECRETS_DIR ?? '/run/secrets';

  const providers = list(env.REGISTRY_PROVIDERS).map((id): ProviderConfig => {
    const base = PROVIDERS[id as ProviderConfig['id']];
    if (!base) throw new Error('REGISTRY_PROVIDERS names an unknown provider');
    const prefix = `REGISTRY_${id.toUpperCase()}`;
    if (id === 'keycloak' && production)
      throw new Error('The local test login cannot be used in production');
    const issuer = env[`${prefix}_ISSUER`] || base.issuer;
    if (!issuer) throw new Error(`${prefix}_ISSUER is required`);
    const clientSecret = readSecret(secrets, `oidc_${id}_secret`);
    if (!clientSecret) throw new Error(`Secret oidc_${id}_secret is required`);
    return {
      id: id as ProviderConfig['id'],
      label: base.label,
      issuer,
      clientId: need(env, `${prefix}_CLIENT_ID`),
      clientSecret,
      scopes: base.scopes,
      pkce: base.pkce,
      internalOrigin: id === 'keycloak' ? env.REGISTRY_KEYCLOAK_INTERNAL_ORIGIN : undefined,
    };
  });

  const admins = list(env.REGISTRY_ADMINS);
  if (admins.some((a) => !/^https?:\/\/[^|\s]+\|[^|\s]+$/.test(a)))
    throw new Error('REGISTRY_ADMINS must be a list of issuer|subject pairs');

  const mode = env.REGISTRY_MAIL_MODE || 'off';
  if (mode !== 'off' && mode !== 'allowlist' && mode !== 'live')
    throw new Error('REGISTRY_MAIL_MODE must be off, allowlist or live');
  const relayKey = readSecret(secrets, 'relay_key');
  if (relayKey !== undefined && relayKey.length < 32)
    throw new Error('Secret relay_key is shorter than 32 characters');
  const db = assertAllowedDatabase(env.REGISTRY_DB_NAME);
  // Both permitted databases are for testing, and the test copy holds real addresses.
  if (mode === 'live')
    throw new Error('REGISTRY_MAIL_MODE live is not available on a test database');

  return {
    production,
    port: int(env, 'PORT', 3100, 1, 65535),
    publicOrigin: origin(env, 'REGISTRY_PUBLIC_ORIGIN', production),
    mongo: {
      uri: assertSafeUri(need(env, 'REGISTRY_DB_URI')),
      db,
      maxTimeMs: int(env, 'REGISTRY_DB_MAX_TIME_MS', 5000, 100, 30000),
    },
    sessionKey: requireSecret(secrets, 'session_key'),
    signingKey: requireSecret(secrets, 'signing_key'),
    sessionHours: int(env, 'REGISTRY_SESSION_HOURS', 12, 1, 168),
    admins,
    providers,
    rateLimitPerMinute: int(env, 'REGISTRY_RATE_LIMIT_PER_MINUTE', 600, 1, 100000),
    copilot: {
      url: env.REGISTRY_COPILOT_URL || undefined,
      sharedKey: readSecret(secrets, 'copilot_shared_key'),
      relayKey,
      dailyRunsPerUser: int(env, 'REGISTRY_COPILOT_DAILY_RUNS', 5, 0, 1000),
      dailySpendCapUsd: int(env, 'REGISTRY_COPILOT_DAILY_SPEND_USD', 2, 0, 500),
    },
    mail: {
      mode,
      host: env.REGISTRY_MAIL_HOST || undefined,
      port: int(env, 'REGISTRY_MAIL_PORT', 1025, 1, 65535),
      user: env.REGISTRY_MAIL_USER || undefined,
      password: readSecret(secrets, 'smtp_password'),
      from: env.REGISTRY_MAIL_FROM || 'DOME Registry <noreply@example.org>',
      allowlist: list(env.REGISTRY_MAIL_ALLOWLIST).map((a) => a.toLowerCase()),
      adminMailbox: mailbox(env, 'REGISTRY_ADMIN_MAILBOX'),
    },
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
