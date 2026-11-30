import { Connection, Types } from 'mongoose';
import { ENTRY_MODEL, REVISION_MODEL } from '../models';
import { clearTestDb, openTestDb } from './db';

describe('models on MongoDB 4.2', () => {
  let db: Connection;
  beforeAll(async () => {
    db = await openTestDb();
    await clearTestDb(db);
  });
  afterAll(() => db.close());

  it('runs on the server version the lab uses', async () => {
    const info = await db.db!.admin().serverInfo();
    expect(String(info.version)).toMatch(/^4\.2\./);
  });

  it('refuses a field the schema does not name', async () => {
    await expect(
      db.model(ENTRY_MODEL).create({
        shortid: 'x',
        uuid: 'y',
        createdAt: new Date(),
        updatedAt: new Date(),
        role: 'admin',
      }),
    ).rejects.toThrow('role');
  });

  it('gives each version number once per entry', async () => {
    const base = {
      entryId: new Types.ObjectId(),
      state: 'published',
      versionNumber: 1,
      schemaVersion: '1.0.0',
      publication: {},
      content: {},
      score: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await db.model(REVISION_MODEL).create(base);
    await expect(db.model(REVISION_MODEL).create(base)).rejects.toMatchObject({ code: 11000 });
    const draft = { ...base, state: 'draft', versionNumber: undefined };
    await db.model(REVISION_MODEL).create(draft);
    await db.model(REVISION_MODEL).create(draft);
  });

  it('lets exactly one of several simultaneous saves win', async () => {
    const _id = new Types.ObjectId();
    await db
      .model(ENTRY_MODEL)
      .create({ _id, shortid: 'cas', uuid: 'cas', createdAt: new Date(), updatedAt: new Date() });
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        db
          .model(ENTRY_MODEL)
          .updateOne({ _id, rev: 0 }, { $set: { locked: true }, $inc: { rev: 1 } }),
      ),
    );
    expect(results.filter((r) => r.modifiedCount === 1)).toHaveLength(1);
  });
});
