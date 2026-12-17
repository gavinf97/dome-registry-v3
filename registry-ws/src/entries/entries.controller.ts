import {
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiExtraModels,
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import type { SchemaDocument } from '../schema-document/to-schema-document';
import { UpstreamUnavailable } from '../resolve/http-client';
import { normaliseIds } from '../resolve/identifiers';
import { Observatory } from '../resolve/observatory';
import { CurrentActor } from '../seams';
import { CompareQueryDto, ListEntriesDto } from './dto/inputs';
import {
  AnswerDto,
  CompareDto,
  EntryDetailDto,
  EntryDetailsDto,
  EntryPageDto,
  ObservatoryDto,
  SectionScoreDto,
  TrailDto,
} from './dto/views';
import { EntryReader } from './entry-reader';
import { EntrySearch } from './entry-search';

/** Public routes. A reader who signed in also learns what they may do. */
@ApiTags('entries')
@ApiExtraModels(AnswerDto, SectionScoreDto)
@Controller('entries')
export class EntriesController {
  constructor(
    private readonly reader: EntryReader,
    private readonly search: EntrySearch,
    private readonly observatory: Observatory,
  ) {}

  @Get()
  @ApiOkResponse({ type: EntryPageDto })
  list(@Query() query: ListEntriesDto): Promise<EntryPageDto> {
    return this.search.list(query);
  }

  @Get(':id')
  @ApiOkResponse({ type: EntryDetailDto })
  @ApiNotFoundResponse()
  @ApiGoneResponse({ description: 'The entry was purged, or its current version is hidden.' })
  get(@Param('id') id: string, @CurrentActor() actor: Actor | null): Promise<EntryDetailDto> {
    return this.reader.get(id, actor);
  }

  @Get(':id/versions/:n')
  @ApiOkResponse({ type: EntryDetailDto })
  @ApiNotFoundResponse()
  @ApiGoneResponse({ description: 'This version is hidden. The body holds hiddenReason.' })
  version(
    @Param('id') id: string,
    @Param('n', ParseIntPipe) n: number,
    @CurrentActor() actor: Actor | null,
  ): Promise<EntryDetailDto> {
    return this.reader.version(id, n, actor);
  }

  @Get(':id/compare')
  @ApiOkResponse({ type: CompareDto })
  compare(
    @Param('id') id: string,
    @Query() { from, to }: CompareQueryDto,
    @CurrentActor() actor: Actor | null,
  ): Promise<CompareDto> {
    return this.reader.compare(id, from, to, actor);
  }

  @Get(':id/trail')
  @ApiOkResponse({ type: TrailDto })
  trail(@Param('id') id: string): Promise<TrailDto> {
    return this.reader.publicTrail(id);
  }

  /** What DOME Observatory says about the paper of a published entry. Null when it is not there. */
  @Get(':id/observatory')
  @ApiOkResponse({ type: ObservatoryDto })
  @ApiNotFoundResponse()
  @ApiServiceUnavailableResponse({ description: 'DOME Observatory did not answer.' })
  async inObservatory(@Param('id') id: string): Promise<ObservatoryDto> {
    const { publication } = await this.reader.get(id, null);
    try {
      return { paper: await this.observatory.find(normaliseIds(publication)) };
    } catch (err) {
      if (err instanceof UpstreamUnavailable)
        throw new ServiceUnavailableException('DOME Observatory did not answer.');
      throw err;
    }
  }

  @Get(':id/schema.json')
  @ApiOkResponse({ description: 'The entry in the form of DOME schema v1.0.0.' })
  schemaDocument(
    @Param('id') id: string,
    @CurrentActor() actor: Actor | null,
  ): Promise<SchemaDocument> {
    return this.reader.schemaDocument(id, actor);
  }

  @Get(':id/details.json')
  @ApiOkResponse({ type: EntryDetailsDto })
  details(@Param('id') id: string, @CurrentActor() actor: Actor | null): Promise<EntryDetailsDto> {
    return this.reader.details(id, actor);
  }

  @Get(':id/jsonld')
  @Header('Content-Type', 'application/ld+json; charset=utf-8')
  @ApiOkResponse({ description: 'schema.org JSON-LD, Bioschemas Dataset profile.' })
  jsonLd(@Param('id') id: string): Promise<Record<string, unknown>> {
    return this.reader.jsonLd(id);
  }
}
