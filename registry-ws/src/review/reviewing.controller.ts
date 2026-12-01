import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Action } from '../permissions/permissions';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import {
  ApproveDto,
  CorrectionDto,
  CorrectionPublicationDto,
  FlagInputDto,
  NewNoteDto,
  ReviewingDto,
  ReviewMessageDto,
  ReviewReasonDto,
} from './dto';
import { Message, NotesService } from './notes.service';
import { PublicationChange, ReviewActions } from './ports';
import { ReviewingService } from './reviewing.service';
import { EntryHead, ReviewScope } from './scope';

/** The fields a correction may change. The journal is left out, because it decides who reviews. */
function publicationChange(input: CorrectionPublicationDto): PublicationChange {
  const { title, authors, year, doi, pmid, pmcid, tags } = input;
  const named = { title, authors, year, doi, pmid, pmcid, tags };
  return Object.fromEntries(Object.entries(named).filter(([, value]) => value !== undefined));
}

@ApiTags('review')
@ApiCookieAuth()
@ApiNotFoundResponse({ description: 'No such entry, or outside the journals you review.' })
@ApiForbiddenResponse({ description: 'You can see the entry and may not do this.' })
@Controller('reviewing')
export class ReviewingController {
  constructor(
    private readonly reviewing: ReviewingService,
    private readonly scope: ReviewScope,
    private readonly writer: ReviewActions,
    private readonly notes: NotesService,
  ) {}

  @Get(':id')
  @ApiOkResponse({ type: ReviewingDto })
  read(@RequiredActor() actor: Actor, @Param('id') id: string): Promise<ReviewingDto> {
    return this.reviewing.read(actor, id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  @ApiConflictResponse({ description: 'The copy changed after you read it.' })
  approve(@RequiredActor() actor: Actor, @Param('id') id: string, @Body() body: ApproveDto) {
    return this.act(actor, 'entry.approve', id, (entry) =>
      this.writer.publish(actor, entry.shortid, {
        rev: body.rev,
        ...(body.note ? { note: body.note } : {}),
      }),
    );
  }

  @Post(':id/return')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  @ApiConflictResponse({ description: 'The copy changed after you read it.' })
  returnToDraft(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() { rev, message }: ReviewMessageDto,
  ) {
    return this.act(actor, 'entry.return', id, (entry) =>
      this.writer.returnToDraft(actor, entry.shortid, { rev, message }),
    );
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  @ApiConflictResponse({ description: 'The copy changed after you read it.' })
  reject(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() { rev, message }: ReviewMessageDto,
  ) {
    return this.act(actor, 'entry.reject', id, (entry) =>
      this.writer.reject(actor, entry.shortid, { rev, message }),
    );
  }

  @Patch(':id/correct')
  @ApiOkResponse({ type: ReviewingDto })
  @ApiConflictResponse({ description: 'The copy changed after you read it.' })
  correct(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() { rev, publication, answers, details, reason }: CorrectionDto,
  ) {
    return this.act(actor, 'entry.correct', id, (entry) =>
      this.writer.correct(actor, entry.shortid, {
        rev,
        reason,
        ...(publication ? { publication: publicationChange(publication) } : {}),
        ...(answers ? { answers } : {}),
        ...(details
          ? { details: details.map(({ path, key, value }) => ({ path, key, value })) }
          : {}),
      }),
    );
  }

  /** Puts a notice on the entry. Its answers stay public. */
  @Post(':id/flag')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  @ApiConflictResponse({ description: 'Not released, or already in this state.' })
  flag(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() { kind, reason }: FlagInputDto,
  ) {
    return this.act(actor, 'entry.flag', id, (entry) =>
      this.writer.flag(actor, entry.shortid, { kind, reason }),
    );
  }

  /** Takes the notice away. */
  @Post(':id/unflag')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  @ApiConflictResponse({ description: 'Not released, or already in this state.' })
  unflag(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() { reason }: ReviewReasonDto,
  ) {
    return this.act(actor, 'entry.flag', id, (entry) =>
      this.writer.unflag(actor, entry.shortid, { reason }),
    );
  }

  /** Takes the answers out of public view. Nothing is deleted. */
  @Post(':id/remove')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  @ApiConflictResponse({ description: 'Not released, or already in this state.' })
  remove(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() { reason }: ReviewReasonDto,
  ) {
    return this.act(actor, 'entry.remove', id, (entry) =>
      this.writer.remove(actor, entry.shortid, { reason }),
    );
  }

  /** Shows a removed entry again. */
  @Post(':id/restore')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  @ApiConflictResponse({ description: 'Not released, or already in this state.' })
  restore(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() { reason }: ReviewReasonDto,
  ) {
    return this.act(actor, 'entry.remove', id, (entry) =>
      this.writer.restore(actor, entry.shortid, { reason }),
    );
  }

  @Post(':id/versions/:n/hide')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  hide(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Param('n', ParseIntPipe) version: number,
    @Body() { reason }: ReviewReasonDto,
  ) {
    return this.act(actor, 'version.hide', id, (entry) =>
      this.writer.hideVersion(actor, entry.shortid, { version, reason }),
    );
  }

  @Post(':id/versions/:n/unhide')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  unhide(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Param('n', ParseIntPipe) version: number,
    @Body() { reason }: ReviewReasonDto,
  ) {
    return this.act(actor, 'version.hide', id, (entry) =>
      this.writer.unhideVersion(actor, entry.shortid, { version, reason }),
    );
  }

  @Post(':id/versions/:n/restore')
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewingDto })
  restoreVersion(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Param('n', ParseIntPipe) version: number,
    @Body() { reason }: ReviewReasonDto,
  ) {
    return this.act(actor, 'version.restore', id, (entry) =>
      this.writer.restoreVersion(actor, entry.shortid, { version, reason }),
    );
  }

  @Post(':id/notes')
  @ApiCreatedResponse({ schema: { $ref: '#/components/schemas/MessageDto' } })
  async note(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: NewNoteDto,
  ): Promise<Message> {
    return this.notes.add(actor, await this.scope.entryFor(actor, 'entry.note', id), body);
  }

  /** Checks first, writes, then reads back what the reviewer should now see. */
  private async act(
    actor: Actor,
    action: Action,
    id: string,
    write: (entry: EntryHead) => Promise<unknown>,
  ): Promise<ReviewingDto> {
    await write(await this.scope.entryFor(actor, action, id));
    return this.reviewing.read(actor, id);
  }
}
