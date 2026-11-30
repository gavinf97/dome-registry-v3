import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Configuration, CustomFetch } from 'openid-client' with {
  'resolution-mode': 'import',
};
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig, ProviderConfig } from '../config/configuration';
import { isOrcid } from '../accounts/orcid';
import { IdentityProfile, LoginRefused, VerifiedIdentity } from './auth.types';

const DISCOVERY_MS = 60 * 60 * 1000;
const TIMEOUT_SECONDS = 10;
const PRODUCTION_ORCID = 'https://orcid.org';

/** The library is an ES module, and this service is compiled to CommonJS. */
const library = () => import('openid-client');

export interface LoginChecks {
  state: string;
  nonce: string;
  verifier?: string;
}

@Injectable()
export class OidcService {
  private readonly logger = new Logger(OidcService.name);
  private readonly cache = new Map<string, { at: number; value: Promise<Configuration> }>();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  provider(id: string): ProviderConfig | undefined {
    return this.config.providers.find((p) => p.id === id);
  }

  /** Built from the configured origin. A Host header never reaches the provider. */
  redirectUri(provider: ProviderConfig): string {
    return `${this.config.publicOrigin}/api/auth/callback/${provider.id}`;
  }

  async start(provider: ProviderConfig): Promise<{ url: string; checks: LoginChecks }> {
    const client = await library();
    const server = await this.discover(provider);
    const checks: LoginChecks = { state: client.randomState(), nonce: client.randomNonce() };
    const params: Record<string, string> = {
      redirect_uri: this.redirectUri(provider),
      scope: provider.scopes,
      state: checks.state,
      nonce: checks.nonce,
    };
    if (provider.pkce) {
      checks.verifier = client.randomPKCECodeVerifier();
      params.code_challenge = await client.calculatePKCECodeChallenge(checks.verifier);
      params.code_challenge_method = 'S256';
    }
    return { url: client.buildAuthorizationUrl(server, params).href, checks };
  }

  /** Swaps the code for an ID token. The library checks state, iss, aud, exp, nonce and signature. */
  async finish(
    provider: ProviderConfig,
    query: string,
    checks: LoginChecks,
  ): Promise<{ identity: VerifiedIdentity; profile: () => Promise<IdentityProfile> }> {
    const client = await library();
    const server = await this.discover(provider);
    const url = new URL(this.redirectUri(provider));
    url.search = query;
    let tokens;
    try {
      tokens = await client.authorizationCodeGrant(server, url, {
        expectedState: checks.state,
        expectedNonce: checks.nonce,
        pkceCodeVerifier: checks.verifier,
        idTokenExpected: true,
      });
    } catch (err) {
      if (err instanceof client.AuthorizationResponseError && err.error === 'access_denied')
        throw new LoginRefused('cancelled');
      this.logger.warn(`Login with ${provider.id} failed (${errorCode(err)})`);
      throw new LoginRefused('login_failed');
    }
    const claims = tokens.claims();
    if (!claims) throw new LoginRefused('login_failed');
    const identity: VerifiedIdentity = {
      issuer: claims.iss,
      subject: claims.sub,
      provider: provider.id,
    };
    // Another provider may repeat an ORCID iD in a claim. Only ORCID itself can prove one.
    if (provider.id === 'orcid') {
      if (!isOrcid(claims.sub)) throw new LoginRefused('login_failed');
      // Test iDs from the ORCID sandbox must not claim real entries on a public server.
      if (provider.issuer === PRODUCTION_ORCID || !this.config.production)
        identity.orcid = claims.sub;
    }
    const profile = async (): Promise<IdentityProfile> => {
      let found: Record<string, unknown> = claims;
      if (!displayName(found) && server.serverMetadata().userinfo_endpoint)
        try {
          const info = await client.fetchUserInfo(server, tokens.access_token, claims.sub);
          found = { ...info, ...claims };
        } catch (err) {
          this.logger.warn(`User info from ${provider.id} was not available (${errorCode(err)})`);
        }
      return {
        name: displayName(found),
        email: typeof found.email === 'string' ? found.email : undefined,
      };
    };
    return { identity, profile };
  }

  /** Looked up on first use and kept for an hour. After a failed refresh the old answer stays. */
  private discover(provider: ProviderConfig): Promise<Configuration> {
    const known = this.cache.get(provider.id);
    if (known && Date.now() - known.at < DISCOVERY_MS) return known.value;
    const value = this.load(provider).catch((err: unknown) => {
      if (known) this.cache.set(provider.id, { at: Date.now(), value: known.value });
      else this.cache.delete(provider.id);
      this.logger.error(`Could not read the settings of ${provider.id} (${errorCode(err)})`);
      if (known) return known.value;
      throw new LoginRefused('provider_unavailable');
    });
    this.cache.set(provider.id, { at: Date.now(), value });
    return value;
  }

  private async load(provider: ProviderConfig): Promise<Configuration> {
    const client = await library();
    const local = !this.config.production;
    const execute = [client.enableNonRepudiationChecks];
    if (local && provider.issuer.startsWith('http:')) execute.push(client.allowInsecureRequests);
    return client.discovery(
      new URL(provider.issuer),
      provider.clientId,
      undefined,
      client.ClientSecretPost(provider.clientSecret),
      {
        execute,
        timeout: TIMEOUT_SECONDS,
        ...(local && provider.internalOrigin
          ? { [client.customFetch]: rewriteOrigin(provider.issuer, provider.internalOrigin) }
          : {}),
      },
    );
  }
}

/** In Docker the browser and the API reach the local Keycloak at different addresses. */
export function rewriteOrigin(issuer: string, internalOrigin: string): CustomFetch {
  const outside = new URL(issuer).origin;
  return (url, options) => {
    const target = new URL(url);
    const href =
      target.origin === outside
        ? new URL(target.pathname + target.search, internalOrigin).href
        : url;
    return fetch(href, options);
  };
}

/** A code for the log. Messages may hold values from the provider, so they are left out. */
function errorCode(err: unknown): string {
  const { code, name } = err as { code?: unknown; name?: unknown };
  return typeof code === 'string' ? code : typeof name === 'string' ? name : 'unknown';
}

function displayName(claims: Record<string, unknown>): string | undefined {
  const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const full = [text(claims.given_name), text(claims.family_name)].filter(Boolean).join(' ');
  return text(claims.name) || full || undefined;
}
