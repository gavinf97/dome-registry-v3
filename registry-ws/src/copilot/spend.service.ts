import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, mongo } from 'mongoose';
import { SPEND_DAY_MODEL, SpendDay } from '../models';

const TIME = 5000;

/** The day in UTC, such as "2026-11-30". */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/**
 * Keeps the total for a day under a cap. The check and the increase are one database operation, so
 * runs that start together cannot pass the cap.
 */
@Injectable()
export class SpendService {
  constructor(@InjectModel(SPEND_DAY_MODEL) private readonly days: Model<SpendDay>) {}

  /** True when the amount was reserved. */
  async reserve(day: string, amount: number, cap: number): Promise<boolean> {
    if (!(amount > 0) || amount > cap) return false;
    const room = { _id: day, reservedUsd: { $lte: cap - amount + 1e-9 } };
    const change = { $inc: { reservedUsd: amount } };
    try {
      await this.days.findOneAndUpdate(room, change, { upsert: true, maxTimeMS: TIME }).exec();
      return true;
    } catch (err) {
      // The day exists already. Either it is full, or another run created it a moment ago.
      if (!(err instanceof mongo.MongoServerError) || err.code !== 11000) throw err;
    }
    const found = await this.days.findOneAndUpdate(room, change, { maxTimeMS: TIME }).exec();
    return found !== null;
  }

  /** Replaces a reserved amount with what the run really cost. */
  async correct(day: string, reserved: number, actual: number): Promise<void> {
    await this.days
      .updateOne({ _id: day }, { $inc: { reservedUsd: actual - reserved } })
      .maxTimeMS(TIME)
      .exec();
  }

  async hasRoom(day: string, amount: number, cap: number): Promise<boolean> {
    const found = await this.days.findById(day).maxTimeMS(TIME).lean().exec();
    return (found?.reservedUsd ?? 0) + amount <= cap + 1e-9;
  }
}
