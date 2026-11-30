import { AppConfig, ProviderConfig } from '../../config/configuration';
import { TEST_DB, TEST_URI } from '../../testing/db';
import { FakeIssuer } from './fake-issuer';

export const ORIGIN = 'http://registry.example.org';

export const providerAt = (
  issuer: FakeIssuer,
  over: Partial<ProviderConfig> = {},
): ProviderConfig => ({
  id: 'keycloak',
  label: 'Test login',
  issuer: issuer.issuer,
  clientId: issuer.clientId,
  clientSecret: issuer.clientSecret,
  scopes: 'openid profile email',
  pkce: true,
  ...over,
});

export const testConfig = (over: Partial<AppConfig> = {}): AppConfig => ({
  production: false,
  port: 0,
  publicOrigin: ORIGIN,
  mongo: { uri: TEST_URI, db: TEST_DB, maxTimeMs: 5000 },
  sessionKey: 's'.repeat(64),
  signingKey: 'k'.repeat(64),
  sessionHours: 12,
  admins: [],
  providers: [],
  rateLimitPerMinute: 10000,
  copilot: { dailyRunsPerUser: 1, dailySpendCapUsd: 1 },
  mail: { mode: 'off', port: 1025, from: 'DOME Registry <noreply@example.org>', allowlist: [] },
  ...over,
});
