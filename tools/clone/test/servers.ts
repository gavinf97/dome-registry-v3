import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BSON, MongoClient, type Document } from 'mongodb';
import { parseServerUri } from '../uri-file';

// Throwaway MongoDB 4.2 containers on this machine. Nothing else is ever used by these tests.
const ports = {
  source: Number(process.env.REGISTRY_TOOLS_SOURCE_PORT ?? 27155),
  target: Number(process.env.REGISTRY_TOOLS_TARGET_PORT ?? 27165),
};
for (const port of Object.values(ports))
  if (!Number.isInteger(port) || port < 27100 || port > 27199)
    throw new Error('Tests only use throwaway containers on ports 27100 to 27199');

export const SOURCE_URI = `mongodb://127.0.0.1:${ports.source}`;
export const TARGET_URI = `mongodb://127.0.0.1:${ports.target}`;
export const source = parseServerUri(SOURCE_URI);
export const target = parseServerUri(TARGET_URI);
export const SOURCE_DB = 'dome_registry_v3_dev';
export const TARGET_DB = 'dome_observatory_test_registry';

const clients: MongoClient[] = [];
export async function connect(uri: string): Promise<MongoClient> {
  const client = await new MongoClient(uri, { directConnection: true }).connect();
  clients.push(client);
  return client;
}
export async function closeAll(): Promise<void> {
  for (const client of clients.splice(0)) await client.close();
}

/** Empties one throwaway database. Only for the two test names on the two test ports. */
export async function reset(client: MongoClient, name: typeof SOURCE_DB | typeof TARGET_DB) {
  const [host] = client.options.hosts;
  if (host?.host !== '127.0.0.1' || !Object.values(ports).includes(host.port!))
    throw new Error('Refusing to empty a database that is not a throwaway container');
  if (name !== SOURCE_DB && name !== TARGET_DB) throw new Error('Refusing to empty this database');
  await client.db(name).dropDatabase();
}

const { DocumentSequence } = require('mongodb/lib/cmap/commands');
export async function insertRaw(client: MongoClient, db: string, coll: string, docs: Uint8Array[]) {
  const documents = new DocumentSequence('documents');
  for (const bytes of docs) documents.push({}, bytes);
  const reply = await client.db(db).command({ insert: coll, documents });
  if (reply.n !== docs.length) throw new Error(`fixture not inserted: ${JSON.stringify(reply)}`);
}

/** Hashes of every raw document, in _id order, read by a separate connection. */
export async function rawHashes(client: MongoClient, db: string, coll: string): Promise<string[]> {
  const found = await client
    .db(db)
    .collection(coll)
    .find({}, { raw: true, sort: { _id: 1 } })
    .toArray();
  return found.map((bytes) =>
    createHash('sha256')
      .update(bytes as unknown as Buffer)
      .digest('hex'),
  );
}

/** The server's own hash of every collection. */
export async function dbHash(client: MongoClient, db: string): Promise<Document> {
  return (await client.db(db).command({ dbHash: 1 })).collections;
}

export const bson = (doc: Document): Uint8Array => BSON.serialize(doc, { ignoreUndefined: false });
export const tempDir = () => mkdtempSync(join(tmpdir(), 'dome-tools-test-'));
