import { Global, Module } from '@nestjs/common';
import { AccountsAdminService } from './accounts/accounts-admin.service';
import {
  AccountEntries,
  AccountsAdmin,
  AdminEntryWriter,
  GrantsAdmin,
  JournalAdmin,
  JournalRequestsAdmin,
} from './admin/ports';
import { EntriesModule } from './entries/entries.module';
import { EntryViews } from './entries/entry-views';
import { EntryWriter } from './entries/entry-writer';
import { MyEntries } from './entries/my-entries';
import { GrantsService } from './journals/grants.service';
import { JournalAdminService } from './journals/journal-admin.service';
import { JournalRequestService } from './journals/journal-request.service';
import { ReviewActions, ReviewViews } from './review/ports';

/** Connects the ports of the review and admin features to the services that do the work. */
@Global()
@Module({
  imports: [EntriesModule],
  providers: [
    { provide: ReviewActions, useExisting: EntryWriter },
    { provide: ReviewViews, useExisting: EntryViews },
    { provide: AdminEntryWriter, useExisting: EntryWriter },
    { provide: AccountEntries, useExisting: MyEntries },
    { provide: AccountsAdmin, useExisting: AccountsAdminService },
    { provide: JournalAdmin, useExisting: JournalAdminService },
    { provide: GrantsAdmin, useExisting: GrantsService },
    { provide: JournalRequestsAdmin, useExisting: JournalRequestService },
  ],
  exports: [
    ReviewActions,
    ReviewViews,
    AdminEntryWriter,
    AccountEntries,
    AccountsAdmin,
    JournalAdmin,
    GrantsAdmin,
    JournalRequestsAdmin,
  ],
})
export class BindingsModule {}
