import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiForbiddenResponse, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { ReviewReasonDto } from '../review/dto';
import { RequiredActor } from '../seams';
import {
  AdminJournalsQueryDto,
  JournalChangeDto,
  JournalRequestDecisionDto,
  JournalRequestsQueryDto,
  NewGrantDto,
  NewJournalDto,
} from './dto';
import { JournalIdPipe, ObjectIdPipe } from './ids';
import { GrantsAdmin, JournalAdmin, JournalRequestsAdmin, PageOf, View } from './ports';
import { requireAdmin } from './require-admin';

@ApiTags('admin')
@ApiCookieAuth()
@ApiForbiddenResponse({ description: 'Admins only.' })
@Controller('admin')
export class AdminJournalsController {
  constructor(
    private readonly journals: JournalAdmin,
    private readonly grants: GrantsAdmin,
    private readonly requests: JournalRequestsAdmin,
  ) {}

  @Get('journals')
  list(
    @RequiredActor() actor: Actor,
    @Query() { q, active, skip, limit }: AdminJournalsQueryDto,
  ): Promise<PageOf<View>> {
    requireAdmin(actor, 'journal.manage');
    return this.journals.list(actor, { q, active, skip, limit });
  }

  @Post('journals')
  create(
    @RequiredActor() actor: Actor,
    @Body() { name, issns, kind }: NewJournalDto,
  ): Promise<View> {
    requireAdmin(actor, 'journal.manage');
    return this.journals.create(actor, { name, issns, kind });
  }

  @Patch('journals/:id')
  update(
    @RequiredActor() actor: Actor,
    @Param('id', JournalIdPipe) id: string,
    @Body() { active, alertMailbox }: JournalChangeDto,
  ): Promise<View> {
    requireAdmin(actor, 'journal.manage');
    if (active === undefined && alertMailbox === undefined)
      throw new BadRequestException('Nothing to change was sent.');
    return this.journals.update(actor, id, {
      ...(active === undefined ? {} : { active }),
      ...(alertMailbox === undefined ? {} : { alertMailbox }),
    });
  }

  @Get('journals/:id/grants')
  listGrants(
    @RequiredActor() actor: Actor,
    @Param('id', JournalIdPipe) id: string,
  ): Promise<View[]> {
    requireAdmin(actor, 'grant.manage');
    return this.grants.list(actor, id);
  }

  @Post('journals/:id/grants')
  grant(
    @RequiredActor() actor: Actor,
    @Param('id', JournalIdPipe) id: string,
    @Body() { accountId, endsAt }: NewGrantDto,
  ): Promise<View> {
    requireAdmin(actor, 'grant.manage');
    const ends = endsAt === undefined ? undefined : new Date(endsAt);
    if (ends && !(ends.getTime() > Date.now()))
      throw new BadRequestException('The end date must be in the future.');
    return this.grants.grant(actor, id, { accountId, ...(ends ? { endsAt: ends } : {}) });
  }

  @Delete('grants/:id')
  @HttpCode(204)
  async revoke(
    @RequiredActor() actor: Actor,
    @Param('id', ObjectIdPipe) id: string,
    @Body() { reason }: ReviewReasonDto,
  ): Promise<void> {
    requireAdmin(actor, 'grant.manage');
    await this.grants.revoke(actor, id, reason);
  }

  @Get('journal-requests')
  listRequests(
    @RequiredActor() actor: Actor,
    @Query() { state, skip, limit }: JournalRequestsQueryDto,
  ): Promise<PageOf<View>> {
    requireAdmin(actor, 'journal.manage');
    return this.requests.list(actor, { state, skip, limit });
  }

  @Patch('journal-requests/:id')
  decide(
    @RequiredActor() actor: Actor,
    @Param('id', ObjectIdPipe) id: string,
    @Body() { state, journalId }: JournalRequestDecisionDto,
  ): Promise<View> {
    requireAdmin(actor, 'journal.manage');
    return this.requests.decide(actor, id, { state, ...(journalId ? { journalId } : {}) });
  }
}
