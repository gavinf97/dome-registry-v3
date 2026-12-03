import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId } from 'mongoose';
import type { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { Account, ACCOUNT_MODEL } from '../models';
import { People } from '../seams';
import { FORMER, UNNAMED } from './text';
import { isOwnIdentity } from './identity-signature';
import { verifiedOrcidOf } from './verified-orcid';

/** Depends on the account collection only, so other features can inject it without a cycle. */
@Injectable()
export class PeopleService extends People {
  constructor(
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    super();
  }

  async publicNames(
    ids: (Types.ObjectId | null | undefined)[],
  ): Promise<Map<string, { id: string; name: string; orcid?: string }>> {
    const wanted = [...new Set(ids.filter((id) => id != null).map(String))];
    const people = new Map(wanted.map((id) => [id, { id, name: UNNAMED }]));
    if (wanted.length === 0) return people;
    const rows = await this.accounts
      .find({ _id: { $in: wanted } })
      .select({ displayName: 1, showName: 1, orcid: 1, deletedAt: 1 })
      .lean<Account[]>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    for (const row of rows) {
      const id = String(row._id);
      if (row.deletedAt) people.set(id, { id, name: FORMER });
      else if (row.showName)
        people.set(id, {
          id,
          name: row.displayName,
          ...(row.orcid ? { orcid: row.orcid } : {}),
        });
    }
    return people;
  }

  async adminIds(): Promise<Types.ObjectId[]> {
    if (this.config.admins.length === 0) return [];
    const rows = await this.accounts
      .find({
        $or: this.config.admins.map((pair) => {
          const [issuer, subject] = pair.split('|');
          return { identities: { $elemMatch: { issuer, subject } } };
        }),
        suspended: false,
        deletedAt: { $exists: false },
      })
      .select({ identities: 1 })
      .limit(100)
      .lean<Pick<Account, '_id' | 'identities'>[]>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    return rows
      .filter((r) =>
        r.identities.some(
          (i) =>
            this.config.admins.includes(`${i.issuer}|${i.subject}`) &&
            isOwnIdentity(this.config.signingKey, r._id, i),
        ),
      )
      .map((r) => r._id);
  }

  async verifiedOrcid(accountId: string): Promise<string | null> {
    if (!isValidObjectId(accountId)) return null;
    const row = await this.accounts
      .findOne({ _id: accountId, deletedAt: { $exists: false } })
      .select({ orcid: 1, identities: 1 })
      .lean<Pick<Account, '_id' | 'orcid' | 'identities'>>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    return verifiedOrcidOf(this.config.signingKey, row);
  }

  /** For sending alerts only. Null until the person confirmed the address here. */
  async contact(
    id: Types.ObjectId,
  ): Promise<{ email: string; alerts: 'immediate' | 'daily' | 'off' } | null> {
    const row = await this.accounts
      .findOne({
        _id: id,
        suspended: false,
        deletedAt: { $exists: false },
        emailConfirmedAt: { $exists: true },
      })
      .select({ email: 1, alerts: 1 })
      .lean<Account>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    return row?.email ? { email: row.email, alerts: row.alerts } : null;
  }
}
