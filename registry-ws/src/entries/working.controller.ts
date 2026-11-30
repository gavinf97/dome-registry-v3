import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { CreateEntryDto, ReasonDto, RevDto, SaveWorkingDto, SubmitDto } from './dto/inputs';
import { EntryDetailDto, WorkingCopyDto } from './dto/views';
import { EntryReader } from './entry-reader';
import { EntryWriter } from './entry-writer';

/** Routes an owner uses to write an entry. */
@ApiTags('writing')
@ApiUnauthorizedResponse()
@Controller('entries')
export class WorkingController {
  constructor(
    private readonly writer: EntryWriter,
    private readonly reader: EntryReader,
  ) {}

  @Post()
  @ApiCreatedResponse({ type: WorkingCopyDto })
  @ApiUnprocessableEntityResponse({ description: 'No paper was found for the identifier.' })
  create(@RequiredActor() actor: Actor, @Body() body: CreateEntryDto): Promise<WorkingCopyDto> {
    return this.writer.create(actor, body);
  }

  @Get(':id/working')
  @ApiOkResponse({ type: WorkingCopyDto })
  @ApiNotFoundResponse()
  working(@RequiredActor() actor: Actor, @Param('id') id: string): Promise<WorkingCopyDto> {
    return this.reader.working(actor, id);
  }

  @Patch(':id/working')
  @ApiOkResponse({ type: WorkingCopyDto })
  @ApiConflictResponse({ description: 'Someone saved first. The body holds current.' })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  save(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: SaveWorkingDto,
  ): Promise<WorkingCopyDto> {
    return this.writer.save(actor, id, body);
  }

  @Post(':id/submit')
  @HttpCode(200)
  @ApiOkResponse({ type: WorkingCopyDto })
  @ApiConflictResponse()
  @ApiUnprocessableEntityResponse({ description: 'A rule is not met. The body holds problems.' })
  submit(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: SubmitDto,
  ): Promise<WorkingCopyDto> {
    return this.writer.submit(actor, id, body);
  }

  @Post(':id/unsubmit')
  @HttpCode(200)
  @ApiOkResponse({ type: WorkingCopyDto })
  @ApiConflictResponse()
  unsubmit(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: RevDto,
  ): Promise<WorkingCopyDto> {
    return this.writer.unsubmit(actor, id, body);
  }

  @Delete(':id/working')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse()
  discard(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: RevDto,
  ): Promise<void> {
    return this.writer.discard(actor, id, body);
  }

  @Post(':id/withdrawal-request')
  @HttpCode(200)
  @ApiOkResponse({ type: EntryDetailDto })
  @ApiConflictResponse()
  requestWithdrawal(
    @RequiredActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: ReasonDto,
  ): Promise<EntryDetailDto> {
    return this.writer.requestWithdrawal(actor, id, body);
  }
}
