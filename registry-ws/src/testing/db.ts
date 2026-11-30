import mongoose, { Connection } from 'mongoose';
import { CONNECTION_OPTIONS, MODELS } from '../database/database.module';

export const TEST_DB = 'dome_registry_v3_dev';
export const TEST_URI = `mongodb://127.0.0.1:${process.env.REGISTRY_TEST_PORT ?? '27142'}`;

/** Connects to the throwaway MongoDB 4.2 and builds the real indexes. */
export async function openTestDb(): Promise<Connection> {
  const connection = await mongoose
    .createConnection(TEST_URI, { dbName: TEST_DB, ...CONNECTION_OPTIONS })
    .asPromise();
  for (const { name, schema } of MODELS) {
    const model = connection.model(name, schema);
    await model.createCollection();
    await model.createIndexes();
  }
  return connection;
}

/** Empties the test collections. Refuses anything that is not a loopback test server. */
export async function clearTestDb(connection: Connection): Promise<void> {
  if (connection.host !== '127.0.0.1' || connection.port === 27017 || connection.name !== TEST_DB)
    throw new Error('Refusing to clear a database that is not the test server');
  for (const { name } of MODELS) await connection.model(name).deleteMany({});
}
