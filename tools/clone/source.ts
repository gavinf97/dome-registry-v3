import { MongoClient, type Document } from 'mongodb';
import { assertSourceDatabase } from './names';
import { armTripwire, CLIENT_OPTIONS, READ_COMMANDS } from './tripwire';
import type { ServerAddress } from './uri-file';

/** Everything the copy can do with the source. There is no other way to reach it. */
export interface SourceReader {
  buildInfo(): Promise<string>;
  listCollections(): Promise<Document[]>;
  listIndexes(collection: string): Promise<Document[]>;
  count(collection: string): Promise<number>;
  find(collection: string, batchSize: number): AsyncIterable<Buffer>;
  close(): Promise<void>;
}

/** Keeps the number types and regular expressions that the driver would otherwise simplify. */
export const EXACT = { promoteValues: false, bsonRegExp: true } as const;
export const MAX_TIME_MS = 60_000;

export async function openSource(address: ServerAddress, database: string): Promise<SourceReader> {
  const name = assertSourceDatabase(database);
  const client = new MongoClient(address.uri, {
    ...CLIENT_OPTIONS,
    readPreference: 'secondaryPreferred',
  });
  armTripwire(client, { label: 'source', database: name, commands: READ_COMMANDS });
  await client.connect();
  const db = client.db(name);
  const reader: SourceReader = {
    buildInfo: async () => String((await client.db('admin').command({ buildInfo: 1 })).version),
    listCollections: () => db.listCollections({}, { maxTimeMS: MAX_TIME_MS, ...EXACT }).toArray(),
    listIndexes: (collection) =>
      db
        .collection(collection)
        .listIndexes({ maxTimeMS: MAX_TIME_MS, ...EXACT })
        .toArray(),
    count: (collection) =>
      db.collection(collection).estimatedDocumentCount({ maxTimeMS: MAX_TIME_MS }),
    // A generator, so the caller never holds the cursor and its client.
    find: async function* (collection, batchSize) {
      yield* db
        .collection<Buffer>(collection)
        .find({}, { raw: true, sort: { _id: 1 }, batchSize, maxTimeMS: MAX_TIME_MS })
        .map((bytes) => bytes as unknown as Buffer);
    },
    close: () => client.close(),
  };
  return Object.freeze(reader);
}
