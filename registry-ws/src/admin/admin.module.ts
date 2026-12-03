import { Module } from '@nestjs/common';
import { ReviewModule } from '../review/review.module';
import { AdminClaimsController } from './admin-claims.controller';
import { AdminEntriesController } from './admin-entries.controller';
import { AdminJournalsController } from './admin-journals.controller';
import { AdminController } from './admin.controller';
import { AssignmentService } from './assignment.service';
import { AuditListing } from './audit-listing.service';
import { OverviewService } from './overview.service';

/**
 * Needs the classes in ports.ts from global modules, and the AuditLog, People and JournalDirectory
 * seams.
 */
@Module({
  imports: [ReviewModule],
  controllers: [
    AdminEntriesController,
    AdminController,
    AdminJournalsController,
    AdminClaimsController,
  ],
  providers: [AssignmentService, AuditListing, OverviewService],
})
export class AdminModule {}
