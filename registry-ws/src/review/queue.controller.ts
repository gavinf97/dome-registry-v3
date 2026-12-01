import { Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiForbiddenResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ApiUnauthorizedResponse } from '@nestjs/swagger';
import { can } from '../permissions/permissions';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { QueuePageDto, QueueQueryDto } from './dto';
import { QueueService } from './queue.service';

@ApiTags('review')
@ApiCookieAuth()
@Controller('queue')
export class QueueController {
  constructor(private readonly queue: QueueService) {}

  /** Entries to review. An admin sees every journal and a curator sees their own. */
  @Get()
  @ApiOkResponse({ type: QueuePageDto })
  @ApiUnauthorizedResponse({ description: 'Nobody is signed in.' })
  @ApiForbiddenResponse({ description: 'This person does not review for any journal.' })
  list(@RequiredActor() actor: Actor, @Query() query: QueueQueryDto): Promise<QueuePageDto> {
    if (!can(actor, 'queue.read'))
      throw new ForbiddenException(
        'You do not review for a journal, but an admin can give you access.',
      );
    return this.queue.list(actor, query);
  }
}
