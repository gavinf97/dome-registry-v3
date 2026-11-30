import { MongoClient, type Document } from 'mongodb';
import { SafeError, TARGET_DATABASE } from './names';
import { EXACT, MAX_TIME_MS } from './source';
import { armTripwire, CLIENT_OPTIONS, READ_COMMANDS } from './tripwire';
import type { ServerAddress } from './uri-file';

// The driver sends insert documents it has parsed and written again, which can change types and
// key order. A document sequence carries the original bytes. This class is internal to the driver,
// so the driver version is pinned and target.test.ts proves the bytes arrive unchanged.
interface RawSequence {
  push(document: Document, bytes: Uint8Array): number;
}
const { DocumentSequence } = require('mongodb/lib/cmap/commands') as {
  DocumentSequence: new (field: string) => RawSequence;
};

const WRITE_CONCERN = { w: 1, j: true };

export interface TargetReader {
  buildInfo(): Promise<string>;
  listCollections(): Promise<Document[]>;
  listIndexes(collection: string): Promise<Document[]>;
  find(collection: string, batchSize: number): AsyncIterable<Buffer>;
  close(): Promise<void>;
}

export interface TargetWriter extends TargetReader {
  createCollection(name: string, options: Document): Promise<void>;
  insertRaw(collection: string, documents: Buffer[]): Promise<void>;
  createIndexes(collection: string, indexes: Document[]): Promise<void>;
}

/** A reader cannot send a write. A writer can create and insert, and nothing else. */
export async function openTarget(address: ServerAddress, mode: 'read'): Promise<TargetReader>;
export async function openTarget(address: ServerAddress, mode: 'write'): Promise<TargetWriter>;
export async function openTarget(
  address: ServerAddress,
  mode: 'read' | 'write',
): Promise<TargetReader> {
  const client = new MongoClient(address.uri, CLIENT_OPTIONS);
  armTripwire(client, {
    label: 'target',
    database: TARGET_DATABASE,
    commands:
      mode === 'write'
        ? { ...READ_COMMANDS, create: true, insert: true, createIndexes: true }
        : READ_COMMANDS,
  });
  await client.connect();
  const db = client.db(TARGET_DATABASE);
  const reader: TargetReader = {
    buildInfo: async () => String((await client.db('admin').command({ buildInfo: 1 })).version),
    listCollections: () => db.listCollections({}, { maxTimeMS: MAX_TIME_MS, ...EXACT }).toArray(),
    listIndexes: (collection) =>
      db
        .collection(collection)
        .listIndexes({ maxTimeMS: MAX_TIME_MS, ...EXACT })
        .toArray(),
    // A generator, so the caller never holds the cursor and its client.
    find: async function* (collection, batchSize) {
      yield* db
        .collection<Buffer>(collection)
        .find({}, { raw: true, sort: { _id: 1 }, batchSize, maxTimeMS: MAX_TIME_MS })
        .map((bytes) => bytes as unknown as Buffer);
    },
    close: () => client.close(),
  };
  if (mode === 'read') return Object.freeze(reader);
  const writer: TargetWriter = {
    ...reader,
    createCollection: async (name, options) => {
      await db.command({ create: name, ...options, writeConcern: WRITE_CONCERN });
    },
    insertRaw: async (collection, documents) => {
      const sequence = new DocumentSequence('documents');
      for (const bytes of documents) sequence.push({}, bytes);
      const reply = await db.command({
        insert: collection,
        ordered: true,
        // The source already accepted these documents. A validator must not block an exact copy.
        bypassDocumentValidation: true,
        writeConcern: WRITE_CONCERN,
        documents: sequence,
      });
      if (reply.n !== documents.length || reply.writeErrors || reply.writeConcernError)
        throw new SafeError('The target did not accept every document in a batch.');
    },
    createIndexes: async (collection, indexes) => {
      await db.command({ createIndexes: collection, indexes, writeConcern: WRITE_CONCERN });
    },
  };
  return Object.freeze(writer);
}
