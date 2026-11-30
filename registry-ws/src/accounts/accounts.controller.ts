import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { clearCookie, sessionCookieName } from '../auth/cookies';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { AccountsService } from './accounts.service';
import { ClaimsService } from './claims.service';
import * as dto from './dto';
import { PersonGuard } from './person.guard';
import { TokensService } from './tokens.service';

@ApiTags('account')
@ApiCookieAuth('registry_session')
@UseGuards(PersonGuard)
@Controller('account')
export class AccountsController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly claims: ClaimsService,
    private readonly tokens: TokensService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Patch()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: dto.AccountDto })
  update(
    @RequiredActor() actor: Actor,
    @Body() body: dto.UpdateAccountDto,
  ): Promise<dto.AccountDto> {
    return this.accounts.update(actor, body);
  }

  @Post('confirm-email')
  @HttpCode(204)
  @ApiNoContentResponse()
  confirm(@RequiredActor() actor: Actor, @Body() body: dto.ConfirmEmailDto): Promise<void> {
    return this.accounts.confirmEmail(actor, body.token);
  }

  @Get('claims')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [dto.ClaimableDto] })
  claimable(@RequiredActor() actor: Actor): Promise<dto.ClaimableDto[]> {
    return this.claims.list(actor);
  }

  @Post('claims')
  @HttpCode(200)
  @ApiOkResponse({ type: dto.ClaimResultDto })
  claim(@RequiredActor() actor: Actor, @Body() body: dto.ClaimDto): Promise<dto.ClaimResultDto> {
    return this.claims.claim(actor, body.ids);
  }

  @Get('tokens')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [dto.TokenDto] })
  listTokens(@RequiredActor() actor: Actor): Promise<dto.TokenDto[]> {
    return this.tokens.list(actor);
  }

  @Post('tokens')
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: dto.NewTokenDto })
  createToken(
    @RequiredActor() actor: Actor,
    @Body() body: dto.CreateTokenDto,
  ): Promise<dto.NewTokenDto> {
    return this.tokens.create(actor, body.name, body.days);
  }

  @Delete('tokens/:id')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeToken(@RequiredActor() actor: Actor, @Param() params: dto.IdParamDto): Promise<void> {
    return this.tokens.remove(actor, params.id);
  }

  @Get('export')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Disposition', 'attachment; filename="dome-registry-account.json"')
  @ApiOkResponse({ description: "The person's own data as a JSON file." })
  export(@RequiredActor() actor: Actor): Promise<Record<string, unknown>> {
    return this.accounts.export(actor);
  }

  @Delete()
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(
    @RequiredActor() actor: Actor,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.accounts.remove(actor);
    clearCookie(res, this.config, sessionCookieName(this.config));
  }
}
