import { Connection, Model } from 'mongoose';
import { SPEND_DAY_MODEL, SpendDay } from '../models';
import { openTestDb } from '../testing/db';
import { dayOf, SpendService } from './spend.service';

describe('daily spend', () => {
  let db: Connection;
  let days: Model<SpendDay>;
  let spend: SpendService;
  const prefix = `copilot-spend-${Date.now()}`;
  let n = 0;
  let day: string;

  beforeAll(async () => {
    db = await openTestDb();
    days = db.model<SpendDay>(SPEND_DAY_MODEL);
    spend = new SpendService(days);
  });
  beforeEach(() => {
    day = `${prefix}-${n++}`;
  });
  afterAll(async () => {
    await days.deleteMany({ _id: { $regex: `^${prefix}` } });
    await db.close();
  });
  const total = async (): Promise<number | undefined> =>
    (await days.findById(day).lean())?.reservedUsd;

  it('never passes the cap when many runs start together on a new day', async () => {
    const results = await Promise.all(Array.from({ length: 60 }, () => spend.reserve(day, 0.2, 2)));
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(await total()).toBeCloseTo(2, 6);
    expect(await days.countDocuments({ _id: day })).toBe(1);
  });

  it('holds while reservations are corrected at the same time', async () => {
    let peak = 0;
    let open = 0;
    const run = async (): Promise<void> => {
      if (!(await spend.reserve(day, 0.5, 2))) return;
      peak = Math.max(peak, ++open);
      await new Promise((r) => setTimeout(r, Math.random() * 10));
      open--;
      await spend.correct(day, 0.5, 0.01);
    };
    await Promise.all(Array.from({ length: 80 }, run));
    expect(peak).toBeLessThanOrEqual(4);
    expect(await total()).toBeLessThanOrEqual(2);
  });

  it('gives back what was not spent', async () => {
    expect(await spend.reserve(day, 2, 2)).toBe(true);
    expect(await spend.reserve(day, 0.1, 2)).toBe(false);
    expect(await spend.hasRoom(day, 0.1, 2)).toBe(false);
    await spend.correct(day, 2, 0.05);
    expect(await total()).toBeCloseTo(0.05, 6);
    expect(await spend.hasRoom(day, 1.9, 2)).toBe(true);
  });

  it.each([
    [0.2, 0],
    [3, 2],
    [0, 2],
    [-1, 2],
    [NaN, 2],
  ])('refuses %p under a cap of %p and writes nothing', async (amount, cap) => {
    expect(await spend.reserve(day, amount, cap)).toBe(false);
    expect(await total()).toBeUndefined();
  });

  it('uses UTC days', () => {
    expect(dayOf(new Date('2026-11-30T23:59:59Z'))).toBe('2026-11-30');
  });
});
