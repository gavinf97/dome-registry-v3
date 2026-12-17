import { Module } from '@nestjs/common';
import { SchemaDocumentModule } from '../schema-document/schema-document.module';
import { AdminWriter } from './admin-writer';
import { DraftExpiry } from './draft-expiry';
import { DraftWriter } from './draft-writer';
import { EntryAccess } from './entry-access';
import { EntryReader } from './entry-reader';
import { EntrySearch } from './entry-search';
import { EntryStore } from './entry-store';
import { EntryViews } from './entry-views';
import { EntryWriter } from './entry-writer';
import { EntriesController } from './entries.controller';
import { JournalAssigner } from './journal-assigner';
import { JournalSync } from './journal-sync';
import { MyEntriesController } from './my-entries.controller';
import { MyEntries } from './my-entries';
import { PublicIndex } from './public-index';
import { Publisher } from './publisher';
import { ReviewWriter } from './review-writer';
import { StatusWriter } from './status-writer';
import { SubmitWriter } from './submit-writer';
import { WorkingController } from './working.controller';
import { WriterTools } from './writer-tools';

/** Entries: the one write path, and the public and owner routes. */
@Module({
  imports: [SchemaDocumentModule],
  controllers: [EntriesController, WorkingController, MyEntriesController],
  providers: [
    PublicIndex,
    EntryStore,
    EntryAccess,
    EntryViews,
    EntryReader,
    EntrySearch,
    MyEntries,
    JournalAssigner,
    Publisher,
    WriterTools,
    JournalSync,
    DraftWriter,
    SubmitWriter,
    DraftExpiry,
    ReviewWriter,
    StatusWriter,
    AdminWriter,
    EntryWriter,
  ],
  exports: [PublicIndex, EntryWriter, EntryReader, EntryAccess, EntryViews, MyEntries],
})
export class EntriesModule {}
