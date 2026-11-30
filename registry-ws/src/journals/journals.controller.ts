import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { People, RequiredActor } from '../seams';
import {
  JournalDetailDto,
  JournalDto,
  JournalRequestMadeDto,
  JournalSearchDto,
  NewJournalRequestDto,
} from './dto';
import { JournalRequestService } from './journal-request.service';
import { JournalsService } from './journals.service';

const JOURNAL_ID = /^[A-Za-z0-9:-]{1,80}$/;

@ApiTags('journals')
@Controller('journals')
export class JournalsController {
  constructor(
    private readonly journals: JournalsService,
    private readonly people: People,
  ) {}

  /** Best match first. */
  @Get()
  @ApiOkResponse({ type: [JournalDto] })
  search(@Query() { q, limit }: JournalSearchDto): Promise<JournalDto[]> {
    return this.journals.search(q ?? '', limit ?? 20);
  }

  @Get(':id')
  @ApiOkResponse({ type: JournalDetailDto })
  @ApiNotFoundResponse({ description: 'There is no such journal.' })
  async get(@Param('id') id: string): Promise<JournalDetailDto> {
    const journal = JOURNAL_ID.test(id) ? await this.journals.find(id) : null;
    if (!journal) throw new NotFoundException('There is no such journal.');
    const ids = await this.journals.namedCurators(id);
    const names = await this.people.publicNames(ids);
    const curators = ids.flatMap((c) => {
      const person = names.get(String(c));
      return person
        ? [{ id: person.id, name: person.name, ...(person.orcid ? { orcid: person.orcid } : {}) }]
        : [];
    });
    return { ...journal, curators };
  }
}

@ApiTags('journals')
@ApiCookieAuth()
@Controller('journal-requests')
export class JournalRequestsController {
  constructor(private readonly requests: JournalRequestService) {}

  /** Asks an admin to add a journal. */
  @Post()
  @ApiCreatedResponse({ type: JournalRequestMadeDto })
  @ApiUnauthorizedResponse({ description: 'Please sign in.' })
  create(
    @RequiredActor() actor: Actor,
    @Body() { name, issn, url, entryId }: NewJournalRequestDto,
  ): Promise<JournalRequestMadeDto> {
    return this.requests.create(actor, { name, issn, url, entryId });
  }
}
