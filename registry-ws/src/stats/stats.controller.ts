import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { JOURNAL_ID } from '../journals/journal-key';
import { JournalStatsDto, StatsDto } from './stats.dto';
import { StatsService } from './stats.service';

@ApiTags('entries')
@Controller('stats')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get()
  @ApiOkResponse({ type: StatsDto })
  get(): Promise<StatsDto> {
    return this.stats.get();
  }
}

@ApiTags('journals')
@Controller('journals')
export class JournalStatsController {
  constructor(private readonly stats: StatsService) {}

  @Get(':id/stats')
  @ApiOkResponse({ type: JournalStatsDto })
  @ApiNotFoundResponse({ description: 'There is no such journal.' })
  async get(@Param('id') id: string): Promise<JournalStatsDto> {
    const stats = JOURNAL_ID.test(id) ? await this.stats.journal(id) : null;
    if (!stats) throw new NotFoundException('There is no such journal.');
    return stats;
  }
}
