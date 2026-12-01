import { Module } from '@nestjs/common';
import { NotesService } from './notes.service';
import { QueueController } from './queue.controller';
import { QueueService } from './queue.service';
import { ReviewingController } from './reviewing.controller';
import { ReviewingService } from './reviewing.service';
import { ReviewScope } from './scope';
import { TrailView } from './trail';

/**
 * Needs ReviewActions and ReviewViews from a global module, and the Alerts, AuditLog, People and
 * JournalDirectory seams.
 */
@Module({
  controllers: [QueueController, ReviewingController],
  providers: [QueueService, ReviewingService, NotesService, ReviewScope, TrailView],
  exports: [QueueService, TrailView],
})
export class ReviewModule {}
