import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NestMiddleware,
  UnauthorizedException,
} from '@nestjs/common';
import { NextFunction, Response } from 'express';
import type { Types } from 'mongoose';
import { AccountStore } from '../accounts/account.store';
import { isOwnIdentity } from '../accounts/identity-signature';
import { TokensService } from '../accounts/tokens.service';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { JournalDirectory } from '../seams';
import type { AuthRequest } from './auth.types';
import { readCookie, sessionCookieName } from './cookies';
import { assertCsrf, isSafeMethod } from './csrf';
import { SessionsService } from './sessions.service';
import { tokenMayCall } from './token-scope';

/**
 * Runs on every request. Works out who is asking and refuses a write that the browser may have
 * been tricked into sending. Controllers do neither of these things themselves.
 */
@Injectable()
export class AuthMiddleware implements NestMiddleware<AuthRequest, Response> {
  private readonly logger = new Logger(AuthMiddleware.name);

  constructor(
    private readonly sessions: SessionsService,
    private readonly accounts: AccountStore,
    private readonly tokens: TokensService,
    private readonly journals: JournalDirectory,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async use(req: AuthRequest, _res: Response, next: NextFunction): Promise<void> {
    req.actor = null;
    req.registrySession = undefined;
    // The health check must answer while the database is away.
    if (/^\/api\/health(\/|\?|$)/.test(req.originalUrl)) return next();

    const cookie = readCookie(req, sessionCookieName(this.config));
    const bearer = /^bearer(?:\s+(.*))?$/i.exec(req.headers.authorization ?? '');
    if (bearer) {
      if (cookie)
        throw new BadRequestException(
          'Send a session cookie or an API token. A request cannot use both.',
        );
      await this.useToken(req, bearer[1]?.trim() ?? '');
    } else if (cookie) {
      await this.useSession(req, cookie);
    }
    next();
  }

  private async useToken(req: AuthRequest, token: string): Promise<void> {
    const accountId = await this.tokens.check(token);
    const account = accountId && (await this.accounts.live(accountId));
    if (!account || account.suspended)
      throw new UnauthorizedException(
        'This API token is not valid. Make a new one in your account.',
      );
    if (!tokenMayCall(req.method, req.originalUrl))
      throw new ForbiddenException('An API token can only read and edit your own drafts.');
    req.actor = {
      accountId: String(account._id),
      isAdmin: false,
      curatorOf: [],
      viaToken: true,
      suspended: false,
    };
  }

  private async useSession(req: AuthRequest, cookie: string): Promise<void> {
    const session = await this.sessions.find(cookie);
    if (!session) return;
    const account = await this.accounts.live(session.accountId);
    const { issuer, subject } = session.identity;
    const known = account?.identities.some(
      (i) =>
        i.issuer === issuer &&
        i.subject === subject &&
        isOwnIdentity(this.config.signingKey, account._id, i),
    );
    // A suspended or deleted account is treated as signed out from this request on.
    if (!account || account.suspended || !known) return;
    if (!isSafeMethod(req.method)) assertCsrf(req, this.config.publicOrigin, session.csrfHash);
    req.registrySession = session;
    req.actor = {
      accountId: String(account._id),
      isAdmin: this.config.admins.includes(`${issuer}|${subject}`),
      curatorOf: await this.grants(account._id),
      suspended: false,
    };
  }

  /** A fault here removes curator rights for this request. Reading public pages still works. */
  private async grants(accountId: Types.ObjectId): Promise<string[]> {
    try {
      return await this.journals.grantsFor(accountId);
    } catch {
      this.logger.error(
        'Journal grants could not be read. Curator rights are off for this request',
      );
      return [];
    }
  }
}
