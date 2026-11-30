import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiFoundResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { AccountsService } from '../accounts/accounts.service';
import { MeDto } from '../accounts/dto';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import type { AuthRequest } from './auth.types';
import { LoginRefused } from './auth.types';
import { ProviderDto } from './auth.dto';
import { clearCookie, readCookie, sessionCookieName } from './cookies';
import { csrfTokenFor } from './csrf';
import { LoginService } from './login.service';
import { SessionsService } from './sessions.service';

@ApiTags('sign in')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly login: LoginService,
    private readonly sessions: SessionsService,
    private readonly accounts: AccountsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('providers')
  @ApiOkResponse({ type: [ProviderDto] })
  providers(): ProviderDto[] {
    return this.config.providers.map(({ id, label }) => ({ id, label }));
  }

  @Get('login/:provider')
  @ApiQuery({ name: 'returnTo', required: false, type: String, example: '/my/entries' })
  @Header('Cache-Control', 'no-store')
  @ApiFoundResponse({ description: 'To the provider, or to the sign-in page with a problem code.' })
  async start(
    @Param('provider') provider: string,
    @Query('returnTo') returnTo: unknown,
    @Res() res: Response,
  ): Promise<void> {
    await this.redirect(res, () => this.login.start(provider, returnTo, res));
  }

  @Get('callback/:provider')
  @Header('Cache-Control', 'no-store')
  @ApiFoundResponse({ description: 'To the page the person came from.' })
  async callback(
    @Param('provider') provider: string,
    @Req() req: AuthRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.redirect(res, () => this.login.finish(provider, req, res));
  }

  /** Adds a login to the signed-in account. Follow it from a page on this site. */
  @Get('link/:provider')
  @ApiQuery({ name: 'returnTo', required: false, type: String, example: '/my/entries' })
  @Header('Cache-Control', 'no-store')
  @ApiFoundResponse({ description: 'To the provider, or to the sign-in page with a problem code.' })
  async link(
    @Param('provider') provider: string,
    @Query('returnTo') returnTo: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.redirect(res, () => this.login.startLink(provider, returnTo, req, res));
  }

  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiNoContentResponse()
  async logout(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response): Promise<void> {
    const name = sessionCookieName(this.config);
    if (req.registrySession) await this.sessions.end(readCookie(req, name));
    clearCookie(res, this.config, name);
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: MeDto })
  async me(@Req() req: AuthRequest): Promise<MeDto> {
    const value = readCookie(req, sessionCookieName(this.config));
    if (!req.actor || !req.registrySession || !value) return { account: null };
    return {
      account: await this.accounts.me(req.actor),
      csrfToken: csrfTokenFor(this.config.sessionKey, value),
    };
  }

  private async redirect(res: Response, work: () => Promise<string>): Promise<void> {
    let target: string;
    try {
      target = await work();
    } catch (err) {
      if (!(err instanceof LoginRefused)) throw err;
      target = `/login?error=${err.code}`;
    }
    res.redirect(302, target);
  }
}
