import mongoose from 'mongoose';
import { loadConfig } from '../config/configuration';
import { CONNECTION_OPTIONS, MODELS } from './database.module';

/** Creates missing indexes. Never drops one. Prints the plan unless --confirm is given. */
async function main(): Promise<void> {
  const config = loadConfig();
  const confirm = process.argv.includes('--confirm');
  await mongoose.connect(config.mongo.uri, { dbName: config.mongo.db, ...CONNECTION_OPTIONS });
  console.log(`Database: ${config.mongo.db}`);
  for (const { name, schema } of MODELS) {
    const model = mongoose.model(name, schema);
    for (const [keys] of schema.indexes())
      console.log(`${model.collection.name} ${JSON.stringify(keys)}`);
    if (confirm) {
      await model.createCollection();
      await model.createIndexes();
    }
  }
  console.log(confirm ? 'Done.' : 'Dry run. Add --confirm to create these indexes.');
  await mongoose.disconnect();
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Failed');
  process.exit(1);
});
