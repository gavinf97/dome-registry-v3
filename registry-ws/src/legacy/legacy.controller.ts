import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { LEGACY_SORTS, parseLegacyQuery } from './legacy-query';
import { LegacyService } from './legacy.service';

type Shape = Record<string, unknown>;

/** Routes of the first Registry that other services still read. New clients use `/entries`. */
@ApiTags('old routes')
@Controller()
export class LegacyController {
  constructor(private readonly legacy: LegacyService) {}

  @Get('review')
  @ApiQuery({ name: 'skip', required: false })
  @ApiQuery({ name: 'limit', required: false, description: 'Up to 1000.' })
  @ApiQuery({ name: 'text', required: false, description: 'A space matches every entry.' })
  @ApiQuery({ name: 'public', required: false })
  @ApiQuery({ name: 'isAiGenerated', required: false, description: 'Inverted, as it always was.' })
  @ApiQuery({ name: 'sort', required: false, enum: LEGACY_SORTS })
  @ApiQuery({ name: 'asc', required: false })
  @ApiQuery({ name: 'filter', required: false })
  @ApiOkResponse({ description: 'Entries in the old list form.' })
  list(@Query() query: Record<string, unknown>): Promise<Shape[]> {
    return this.legacy.list(parseLegacyQuery(query));
  }

  @Get('review/total')
  @ApiOkResponse({ type: Number })
  total(): Promise<number> {
    return this.legacy.total();
  }

  /** The old count also held private entries. This one counts published entries only. */
  @Get('review/totalpub')
  @ApiOkResponse({ type: Number })
  totalPub(): Promise<number> {
    return this.legacy.total();
  }

  @Get('review/latest')
  @ApiOkResponse({ description: 'Ten entries in the old form.' })
  latest(): Promise<Shape[]> {
    return this.legacy.latest();
  }

  @Get('review/pmid/:pmid')
  @ApiOkResponse({ description: 'One entry in the old form.' })
  byPmid(@Param('pmid') pmid: string): Promise<Shape> {
    return this.legacy.byPmid(pmid);
  }

  @Get('review/:shortid')
  @ApiOkResponse({ description: 'One entry in the old form.' })
  byShortid(@Param('shortid') shortid: string): Promise<Shape> {
    return this.legacy.byShortid(shortid);
  }

  @Get('markup/:shortid')
  @ApiOkResponse({ description: 'The old JSON-LD.' })
  markup(@Param('shortid') shortid: string): Promise<Shape> {
    return this.legacy.markup(shortid);
  }
}
