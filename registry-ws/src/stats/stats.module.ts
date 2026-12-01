import { Module } from '@nestjs/common';
import { EntriesModule } from '../entries/entries.module';
import { SitemapController } from './sitemap.controller';
import { SitemapService } from './sitemap.service';
import { StatsController } from './stats.controller';
import { StatsService } from './stats.service';

@Module({
  imports: [EntriesModule],
  controllers: [StatsController, SitemapController],
  providers: [StatsService, SitemapService],
})
export class StatsModule {}
