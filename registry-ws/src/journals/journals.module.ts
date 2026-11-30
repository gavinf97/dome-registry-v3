import { Global, Module } from '@nestjs/common';
import { JournalDirectory } from '../seams';
import { GrantReader } from './grant-reader.service';
import { GrantsService } from './grants.service';
import { JournalAdminService } from './journal-admin.service';
import { JournalRequestService } from './journal-request.service';
import { JournalRequestsController, JournalsController } from './journals.controller';
import { JournalsService } from './journals.service';

/**
 * Needs the AuditLog, People and Alerts seams from global modules. JournalDirectory itself needs
 * AuditLog only, so accounts and mail can inject it without a cycle.
 */
@Global()
@Module({
  controllers: [JournalsController, JournalRequestsController],
  providers: [
    GrantReader,
    GrantsService,
    JournalAdminService,
    JournalRequestService,
    JournalsService,
    { provide: JournalDirectory, useExisting: JournalsService },
  ],
  exports: [
    GrantsService,
    JournalAdminService,
    JournalDirectory,
    JournalRequestService,
    JournalsService,
  ],
})
export class JournalsModule {}
