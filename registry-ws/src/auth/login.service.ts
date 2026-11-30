import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { IdentitiesService } from '../accounts/identities.service';
import { randomToken } from '../common/signing';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig, ProviderConfig } from '../config/configuration';
import { AuthRequest, LoginRefused } from './auth.types';
import { clearCookie, loginCookieName, readCookie, sessionCookieName, setCookie } from './cookies';
import { isSameOriginNavigation } from './csrf';
import { LOGIN_MINUTES, openLogin, sealLogin, UsedLogins } from './login-cookie';
import { OidcService } from './oidc.service';
import { safeReturnTo } from './return-to';
import { SessionsService } from './sessions.service';

/** Adding a login changes who can open the account, so the person must have signed in recently. */
export const FRESH_MINUTES = 15;

@Injectable()
export class LoginService {
  private readonly used = new UsedLogins();

  constructor(
    private readonly oidc: OidcService,
    private readonly sessions: SessionsService,
    private readonly identities: IdentitiesService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Returns the address at the provider. */
  async start(
    providerId: string,
    returnTo: unknown,
    res: Response,
    linkSession?: string,
  ): Promise<string> {
    const provider = this.known(providerId);
    const { url, checks } = await this.oidc.start(provider);
    const lifetime = LOGIN_MINUTES * 60_000;
    const sealed = sealLogin(this.config.sessionKey, {
      id: randomToken(16),
      provider: provider.id,
      ...checks,
      returnTo: safeReturnTo(returnTo, linkSession ? '/account' : '/'),
      linkSession,
      expires: Date.now() + lifetime,
    });
    setCookie(res, this.config, loginCookieName(this.config), sealed, lifetime);
    return url;
  }

  async startLink(
    providerId: string,
    returnTo: unknown,
    req: AuthRequest,
    res: Response,
  ): Promise<string> {
    this.known(providerId);
    const session = req.registrySession;
    const fresh = session && Date.now() - session.createdAt.getTime() < FRESH_MINUTES * 60_000;
    // Another site must not be able to start this, or it could add its own login to the account.
    if (!fresh || !isSameOriginNavigation(req, this.config.publicOrigin))
      throw new LoginRefused('sign_in_again');
    return this.start(providerId, returnTo, res, session.id);
  }

  /** Returns the page to show. The login cookie is cleared whatever happens. */
  async finish(providerId: string, req: AuthRequest, res: Response): Promise<string> {
    const provider = this.known(providerId);
    const name = loginCookieName(this.config);
    const login = openLogin(this.config.sessionKey, readCookie(req, name));
    clearCookie(res, this.config, name);
    if (!login || login.provider !== provider.id || !this.used.take(login.id, login.expires))
      throw new LoginRefused('login_expired');

    const mark = req.originalUrl.indexOf('?');
    const query = mark < 0 ? '' : req.originalUrl.slice(mark);
    const { identity, profile } = await this.oidc.finish(provider, query, login);

    if (login.linkSession) {
      const session = req.registrySession;
      if (!session || session.id !== login.linkSession) throw new LoginRefused('sign_in_again');
      await this.identities.link(session.accountId, identity);
      return login.returnTo;
    }

    const accountId = await this.identities.signIn(identity, profile);
    const cookie = sessionCookieName(this.config);
    await this.sessions.end(readCookie(req, cookie));
    const { value, expiresAt } = await this.sessions.create(accountId, identity);
    setCookie(res, this.config, cookie, value, expiresAt.getTime() - Date.now());
    return login.returnTo;
  }

  private known(id: string): ProviderConfig {
    const provider = this.oidc.provider(id);
    if (!provider) throw new NotFoundException('This sign-in provider is not available.');
    return provider;
  }
}
