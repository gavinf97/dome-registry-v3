import { MongoClient } from 'mongodb';
import { armTripwire, CLIENT_OPTIONS, READ_COMMANDS } from '../tripwire';
import { SOURCE_DB, SOURCE_URI } from './servers';

/** Runs one command on a guarded connection. The parent checks that it never arrived. */
async function main() {
  const [database, command] = JSON.parse(process.argv[2]!) as [string, Record<string, unknown>];
  const client = new MongoClient(SOURCE_URI, CLIENT_OPTIONS);
  armTripwire(client, { label: 'source', database: SOURCE_DB, commands: READ_COMMANDS });
  await client.connect();
  await client.db(database).command(command);
  await client.close();
  console.log('SENT');
}
void main();
