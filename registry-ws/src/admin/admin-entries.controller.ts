import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiForbiddenResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { QueuePageDto } from '../review/dto';
import { QueueService } from '../review/queue.service';
import { RequiredActor } from '../seams';
import { AssignmentService } from './assignment.service';
import {
  AdminEntriesQueryDto,
  AssignDto,
  BulkAssignDto,
  BulkAssignResultsDto,
  LockDto,
  PurgeDto,
  SetJournalDto,
  TransferDto,
} from './dto';
import { ShortIdPipe } from './ids';
import { AdminEntryWriter, View } from './ports';
import { requireAdmin } from './require-admin';

const DETAIL = { schema: { $ref: '#/components/schemas/EntryDetailDto' } };

@ApiTags('admin')
@ApiCookieAuth()
@ApiForbiddenResponse({ description: 'Admins only.' })
@Controller('admin/entries')
export class AdminEntriesController {
  constructor(
    private readonly writer: AdminEntryWriter,
    private readonly assignments: AssignmentService,
    private readonly queue: QueueService,
  ) {}

  /** Every entry, also drafts that were never sent, with the counts of each state. */
  @Get()
  @ApiOkResponse({ type: QueuePageDto })
  list(@RequiredActor() actor: Actor, @Query() query: AdminEntriesQueryDto): Promise<QueuePageDto> {
    requireAdmin(actor, 'account.manage');
    return this.queue.list(actor, query);
  }

  /** Assigns several entries to one reviewer, or to nobody. */
  @Post('assign')
  @HttpCode(200)
  @ApiOkResponse({ type: BulkAssignResultsDto })
  async assignMany(
    @RequiredActor() actor: Actor,
    @Body() { ids, accountId }: BulkAssignDto,
  ): Promise<BulkAssignResultsDto> {
    requireAdmin(actor, 'entry.assign');
    return { results: await this.assignments.assignMany(actor, ids, accountId) };
  }

  @Post(':id/lock')
  @HttpCode(200)
  @ApiOkResponse(DETAIL)
  lock(
    @RequiredActor() actor: Actor,
    @Param('id', ShortIdPipe) id: string,
    @Body() { locked, reason }: LockDto,
  ): Promise<View> {
    requireAdmin(actor, 'entry.lock');
    return this.writer.lock(actor, id, { locked, reason });
  }

  @Post(':id/transfer')
  @HttpCode(200)
  @ApiOkResponse(DETAIL)
  transfer(
    @RequiredActor() actor: Actor,
    @Param('id', ShortIdPipe) id: string,
    @Body() { accountId, reason }: TransferDto,
  ): Promise<View> {
    requireAdmin(actor, 'entry.transfer');
    return this.writer.transfer(actor, id, { accountId, reason });
  }

  @Post(':id/journal')
  @HttpCode(200)
  @ApiOkResponse(DETAIL)
  setJournal(
    @RequiredActor() actor: Actor,
    @Param('id', ShortIdPipe) id: string,
    @Body() { journalId, reason }: SetJournalDto,
  ): Promise<View> {
    requireAdmin(actor, 'entry.setJournal');
    return this.writer.setJournal(actor, id, { journalId, reason });
  }

  @Post(':id/assign')
  @HttpCode(200)
  @ApiOkResponse(DETAIL)
  assign(
    @RequiredActor() actor: Actor,
    @Param('id', ShortIdPipe) id: string,
    @Body() { accountId }: AssignDto,
  ): Promise<View> {
    requireAdmin(actor, 'entry.assign');
    return this.assignments.assign(actor, id, accountId);
  }

  /** Removes the content for good. For legal requests only. */
  @Post(':id/purge')
  @HttpCode(200)
  @ApiOkResponse({ schema: { $ref: '#/components/schemas/TombstoneDto' } })
  purge(
    @RequiredActor() actor: Actor,
    @Param('id', ShortIdPipe) id: string,
    @Body() { confirm, reason }: PurgeDto,
  ): Promise<View> {
    requireAdmin(actor, 'entry.purge');
    if (confirm !== id)
      throw new BadRequestException(
        'The id you typed is not the id of this entry, so nothing was removed.',
      );
    return this.writer.purge(actor, id, { confirm, reason });
  }
}
