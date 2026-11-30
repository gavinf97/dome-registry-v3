import { Connection, Model, Types } from 'mongoose';
import type { AppConfig } from '../config/configuration';
import { AUDIT_MODEL, AuditEvent } from '../models';
import type { AuditInput } from '../seams';
import { openTestDb } from '../testing/db';
import { AuditService } from './audit.service';

const config = { signingKey: 'k'.repeat(64), mongo: { maxTimeMs: 5000 } } as AppConfig;

describe('AuditService on MongoDB 4.2', () => {
  let db: Connection;
  let model: Model<AuditEvent>;
  let stream: string;

  const service = (): AuditService => new AuditService(model, config);
  const input = (over: Partial<AuditInput> = {}): AuditInput => ({
    stream,
    actor: { accountId: new Types.ObjectId().toHexString(), isAdmin: false, curatorOf: [] },
    actorRole: 'owner',
    action: 'saved',
    changedFields: ['dataset/splits'],
    detail: { version: 1, nested: { empty: {} } },
    isPublic: false,
    ...over,
  });

  beforeAll(async () => {
    db = await openTestDb();
    model = db.model<AuditEvent>(AUDIT_MODEL);
  });
  beforeEach(() => {
    stream = `audit-test-${new Types.ObjectId().toHexString()}`;
  });
  afterEach(() => model.deleteMany({ stream }));
  afterAll(() => db.close());

  it('appends events that verify after a round trip', async () => {
    const audit = service();
    await audit.append(
      input({ revisionId: new Types.ObjectId(), reason: 'Because', scoreAfter: 3 }),
    );
    await audit.append(input({ actor: null, actorRole: 'system', detail: {} }));
    await audit.append(input({ actor: { ...input().actor!, viaToken: true } }));
    const { events, intact } = await service().read(stream, { publicOnly: false });
    expect(intact).toBe(true);
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(events[2]!.viaToken).toBe(true);
  });

  it('returns public events only and still verifies the whole chain', async () => {
    const audit = service();
    await audit.append(input());
    await audit.append(input({ action: 'published', isPublic: true }));
    expect((await audit.read(stream, { publicOnly: true })).events).toHaveLength(1);
    await model.updateOne({ stream, seq: 1 }, { $set: { reason: 'Changed by hand' } });
    const read = await audit.read(stream, { publicOnly: true });
    expect(read.intact).toBe(false);
  });

  it('reports a deleted event in the middle', async () => {
    const audit = service();
    for (let i = 0; i < 4; i++) await audit.append(input());
    await model.deleteOne({ stream, seq: 2 });
    expect((await service().read(stream, { publicOnly: false })).intact).toBe(false);
  });

  it('reports a cut tail while the process remembers it, and cannot after a restart', async () => {
    const audit = service();
    for (let i = 0; i < 3; i++) await audit.append(input());
    await model.deleteOne({ stream, seq: 3 });
    expect((await audit.read(stream, { publicOnly: false })).intact).toBe(false);
    expect((await service().read(stream, { publicOnly: false })).intact).toBe(true);
  });

  it('reports a removed stream while the process remembers it', async () => {
    const audit = service();
    await audit.append(input());
    await model.deleteMany({ stream });
    expect((await audit.read(stream, { publicOnly: false })).intact).toBe(false);
  });

  it('gives each of many simultaneous events its own place', async () => {
    const services = [service(), service()];
    await Promise.all(
      Array.from({ length: 16 }, (_, i) => services[i % 2]!.append(input({ action: `a${i}` }))),
    );
    const { events, intact } = await service().read(stream, { publicOnly: false });
    expect(intact).toBe(true);
    expect(events).toHaveLength(16);
    expect(new Set(events.map((e) => e.action)).size).toBe(16);
  });

  it('passes on any other database fault', async () => {
    jest.spyOn(model, 'create').mockRejectedValueOnce(new Error('away'));
    await expect(service().append(input())).rejects.toThrow('away');
  });
});
