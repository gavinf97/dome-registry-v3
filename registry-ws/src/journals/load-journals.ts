import mongoose from 'mongoose';
import { loadConfig } from '../config/configuration';
import { CONNECTION_OPTIONS } from '../database/database.module';
import { JOURNAL_MODEL, journalSchema } from '../models';
import type { Journal } from '../models';
import { readJournalList } from './journal-list';
import { loadJournals } from './journal-loader';

/** Loads the journal list. Prints the plan and writes nothing unless --confirm is given. */
async function main(): Promise<void> {
  const config = loadConfig();
  const confirm = process.argv.includes('--confirm');
  const list = readJournalList();
  await mongoose.connect(config.mongo.uri, { dbName: config.mongo.db, ...CONNECTION_OPTIONS });
  try {
    console.log(`Database: ${config.mongo.db}`);
    const plan = await loadJournals(mongoose.model<Journal>(JOURNAL_MODEL, journalSchema), list, {
      confirm,
      maxTimeMs: 60_000,
    });
    console.log(JSON.stringify(plan, null, 2));
    console.log(confirm ? 'Done.' : 'Dry run. Add --confirm to write these changes.');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Failed');
  process.exit(1);
});
