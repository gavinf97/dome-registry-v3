import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { Account, ACCOUNT_MODEL } from '../models';

export type LiveAccount = Pick<Account, '_id' | 'identities' | 'suspended'>;

/** The small reads that every request needs. */
@Injectable()
export class AccountStore {
  constructor(
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** An account that was not deleted. The caller must still look at `suspended`. */
  live(id: Types.ObjectId): Promise<LiveAccount | null> {
    return this.accounts
      .findOne({ _id: id, deletedAt: { $exists: false } })
      .select({ identities: 1, suspended: 1 })
      .lean<LiveAccount>()
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .exec();
  }
}
