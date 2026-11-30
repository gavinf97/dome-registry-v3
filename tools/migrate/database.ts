import { MongoClient, type Document, type ObjectId } from 'mongodb';
import { SafeError, TARGET_DATABASE } from '../clone/names';
import { armTripwire, CLIENT_OPTIONS, READ_COMMANDS } from '../clone/tripwire';
import { assertApproved, type ServerAddress } from '../clone/uri-file';

export const WRITTEN = ['entries', 'revisions', 'audit_events'] as const;
export type WrittenCollection = (typeof WRITTEN)[number];
const MAX_TIME_MS = 60_000;

/** A guarded handle. It can add documents to three collections. It cannot update or delete. */
export interface MigrationDb {
  collections(): Promise<string[]>;
  uniqueIndexes(collection: string): Promise<string[]>;
  rawReviews(): AsyncIterable<Uint8Array>;
  /** Ids and ORCIDs only. */
  owners(): Promise<Map<string, { orcid?: string }>>;
  /** Names and addresses, for the check that none of them was carried over. */
  personalStrings(): Promise<string[]>;
  all(collection: WrittenCollection | 'journals', projection?: Document): Promise<Document[]>;
  byId(collection: WrittenCollection, id: ObjectId): Promise<Document | null>;
  /** Returns false when a document with one of its unique keys is already there. */
  insert(collection: WrittenCollection, document: Document): Promise<boolean>;
  close(): Promise<void>;
}

export async function openMigrationDb(
  address: ServerAddress,
  mode: 'read' | 'write',
  remoteApproved: boolean,
): Promise<MigrationDb> {
  assertApproved([address], remoteApproved);
  const client = new MongoClient(address.uri, CLIENT_OPTIONS);
  armTripwire(client, {
    label: 'migration',
    database: TARGET_DATABASE,
    commands: mode === 'write' ? { ...READ_COMMANDS, insert: WRITTEN } : READ_COMMANDS,
  });
  await client.connect();
  const db = client.db(TARGET_DATABASE);
  const maxTimeMS = MAX_TIME_MS;
  return Object.freeze<MigrationDb>({
    collections: async () =>
      (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name),
    uniqueIndexes: async (collection) =>
      (await db.collection(collection).listIndexes({ maxTimeMS }).toArray())
        .filter((index) => index.unique)
        .map((index) => Object.keys(index.key as Document).join(',')),
    rawReviews: async function* () {
      yield* db
        .collection<Buffer>('reviews')
        .find({}, { raw: true, sort: { _id: 1 }, batchSize: 200, maxTimeMS })
        .map((bytes) => bytes as unknown as Buffer);
    },
    owners: async () => {
      const users = await db
        .collection('users')
        .find({}, { projection: { orcid: 1 }, maxTimeMS })
        .toArray();
      return new Map(users.map((user) => [String(user._id), { orcid: user.orcid }]));
    },
    personalStrings: async () => {
      const users = await db
        .collection('users')
        .find({}, { projection: { _id: 0, email: 1, name: 1, surname: 1 }, maxTimeMS })
        .toArray();
      return users
        .flatMap((user) => Object.values(user))
        .filter((value): value is string => typeof value === 'string' && value.trim().length > 3);
    },
    all: (collection, projection = {}) =>
      db
        .collection(collection)
        .find({}, { projection, sort: { _id: 1 }, maxTimeMS })
        .toArray(),
    byId: (collection, id) => db.collection(collection).findOne({ _id: id }, { maxTimeMS }),
    insert: async (collection, document) => {
      if (mode !== 'write') throw new SafeError('This connection is read only.');
      try {
        await db.collection(collection).insertOne(document, { writeConcern: { w: 1, j: true } });
        return true;
      } catch (err) {
        if ((err as { code?: unknown }).code === 11000) return false;
        throw err;
      }
    },
    close: () => client.close(),
  });
}
