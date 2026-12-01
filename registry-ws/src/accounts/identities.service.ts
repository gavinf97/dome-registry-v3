import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import type { FilterQuery, Model } from 'mongoose';
import { isEmail } from 'class-validator';
import { IdentityProfile, LoginRefused, VerifiedIdentity } from '../auth/auth.types';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { Account, ACCOUNT_MODEL, Identity } from '../models';
import { Alerts, AuditLog } from '../seams';
import { isOwnIdentity, signIdentity } from './identity-signature';
import { cleanName, UNNAMED } from './text';

const MAX_IDENTITIES = 10;
const isDuplicate = (err: unknown): boolean => (err as { code?: unknown }).code === 11000;
const withIdentity = (i: VerifiedIdentity): FilterQuery<Account> => ({
  identities: { $elemMatch: { issuer: i.issuer, subject: i.subject } },
});

/** Matches a verified login to an account by issuer and subject. Email is never used. */
@Injectable()
export class IdentitiesService {
  private readonly logger = new Logger(IdentitiesService.name);

  constructor(
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    private readonly audit: AuditLog,
    private readonly alerts: Alerts,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The account id. Makes an account on a first login. */
  async signIn(
    identity: VerifiedIdentity,
    profile: () => Promise<IdentityProfile>,
  ): Promise<Types.ObjectId> {
    const known = await this.recordLogin(identity);
    if (known) return known;
    const { name, email } = await profile();
    try {
      return await this.create(identity, name, email);
    } catch (err) {
      if (!isDuplicate(err)) throw err;
      // Two first logins at once, or the ORCID iD already sits on another account.
      const other = await this.recordLogin(identity);
      if (other) return other;
      throw new LoginRefused('orcid_in_use');
    }
  }

  /** Adds a login to an account. Refuses one that belongs to somebody else. */
  async link(accountId: Types.ObjectId, identity: VerifiedIdentity): Promise<void> {
    const holder = await this.find(withIdentity(identity));
    if (holder) {
      if (String(holder._id) === String(accountId)) return;
      throw new LoginRefused('identity_in_use');
    }
    if (identity.orcid && (await this.find({ orcid: identity.orcid, _id: { $ne: accountId } })))
      throw new LoginRefused('orcid_in_use');
    try {
      const result = await this.accounts
        .updateOne(
          {
            _id: accountId,
            suspended: false,
            deletedAt: { $exists: false },
            [`identities.${MAX_IDENTITIES - 1}`]: { $exists: false },
            identities: {
              $not: { $elemMatch: { issuer: identity.issuer, subject: identity.subject } },
            },
            // An account keeps the ORCID iD it has.
            ...(identity.orcid ? { orcid: { $in: [null, identity.orcid] } } : {}),
          },
          {
            $push: {
              identities: this.signed(accountId, identity, new Date()),
            },
            ...(identity.orcid ? { $set: { orcid: identity.orcid } } : {}),
          },
        )
        .maxTimeMS(this.config.mongo.maxTimeMs);
      if (result.modifiedCount !== 1) throw new LoginRefused('login_failed');
    } catch (err) {
      if (isDuplicate(err)) throw new LoginRefused('identity_in_use');
      throw err;
    }
    await this.record(accountId, 'account.identity_added', identity);
  }

  private async recordLogin(identity: VerifiedIdentity): Promise<Types.ObjectId | null> {
    const account = await this.find(withIdentity(identity));
    if (!account) return null;
    const own = account.identities.some(
      (i) =>
        i.issuer === identity.issuer &&
        i.subject === identity.subject &&
        isOwnIdentity(this.config.signingKey, account._id, i),
    );
    if (!own) {
      this.logger.warn('A login with a bad signature was refused');
      throw new LoginRefused('login_failed');
    }
    if (account.suspended) throw new LoginRefused('suspended');
    await this.accounts
      .updateOne({ _id: account._id }, { $set: { lastLoginAt: new Date() } })
      .maxTimeMS(this.config.mongo.maxTimeMs);
    return account._id;
  }

  private async create(
    identity: VerifiedIdentity,
    name: string | undefined,
    email: string | undefined,
  ): Promise<Types.ObjectId> {
    const now = new Date();
    const _id = new Types.ObjectId();
    await this.accounts.create({
      _id,
      identities: [this.signed(_id, identity, now)],
      orcid: identity.orcid,
      displayName: cleanName(name ?? '') || UNNAMED,
      // Kept as a suggestion. Nothing is sent to it until the person confirms it here.
      email: isEmail(email) && email!.length <= 254 ? email : undefined,
      createdAt: now,
      lastLoginAt: now,
    });
    await this.record(_id, 'account.created', identity);
    // Holds nothing about the person. The key makes it one alert an hour, however many join.
    await this.alerts.toAdmins(
      'account-created',
      {},
      `account-created:${now.toISOString().slice(0, 13)}`,
    );
    return _id;
  }

  private signed(accountId: Types.ObjectId, i: VerifiedIdentity, linkedAt: Date): Identity {
    const { issuer, subject, provider } = i;
    return signIdentity(this.config.signingKey, accountId, { issuer, subject, provider, linkedAt });
  }

  private find(
    filter: FilterQuery<Account>,
  ): Promise<Pick<Account, '_id' | 'suspended' | 'identities'> | null> {
    return this.accounts
      .findOne({ ...filter, deletedAt: { $exists: false } })
      .select({ suspended: 1, identities: 1 })
      .lean<Pick<Account, '_id' | 'suspended' | 'identities'>>()
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .exec();
  }

  /** The login already happened, so a fault in the trail is logged and does not undo it. */
  private async record(
    accountId: Types.ObjectId,
    action: string,
    identity: VerifiedIdentity,
  ): Promise<void> {
    try {
      await this.audit.append({
        stream: `account:${String(accountId)}`,
        actor: { accountId: String(accountId), isAdmin: false, curatorOf: [] },
        actorRole: 'owner',
        action,
        detail: { provider: identity.provider },
        isPublic: false,
      });
    } catch {
      this.logger.error(`The trail did not record ${action}`);
    }
  }
}
