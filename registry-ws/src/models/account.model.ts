import { Schema, Types } from 'mongoose';

export interface Identity {
  issuer: string;
  subject: string;
  provider: string;
  linkedAt: Date;
  /** Ties the login to this account. A login without a valid one is ignored. */
  signature: string;
}

/** A person. Holds no role: admins come from config and curators from signed grants. */
export interface Account {
  _id: Types.ObjectId;
  identities: Identity[];
  /** Set only after a direct ORCID login. */
  orcid?: string;
  displayName: string;
  showName: boolean;
  email?: string;
  emailConfirmedAt?: Date;
  emailTokenHash?: string;
  emailTokenExpires?: Date;
  alerts: 'immediate' | 'daily' | 'off';
  suspended: boolean;
  createdAt: Date;
  lastLoginAt?: Date;
  deletedAt?: Date;
}

export const ACCOUNT_MODEL = 'Account';
export const accountSchema = new Schema<Account>(
  {
    identities: [
      new Schema<Identity>(
        {
          issuer: { type: String, required: true },
          subject: { type: String, required: true },
          provider: { type: String, required: true },
          linkedAt: { type: Date, required: true },
          signature: { type: String, required: true },
        },
        { _id: false },
      ),
    ],
    orcid: String,
    displayName: { type: String, required: true },
    showName: { type: Boolean, default: false },
    email: String,
    emailConfirmedAt: Date,
    emailTokenHash: String,
    emailTokenExpires: Date,
    alerts: { type: String, enum: ['immediate', 'daily', 'off'], default: 'immediate' },
    suspended: { type: Boolean, default: false },
    createdAt: { type: Date, required: true },
    lastLoginAt: Date,
    deletedAt: Date,
  },
  { collection: 'accounts', strict: 'throw', versionKey: false },
);
accountSchema.index(
  { 'identities.issuer': 1, 'identities.subject': 1 },
  { unique: true, partialFilterExpression: { 'identities.0': { $exists: true } } },
);
accountSchema.index({ orcid: 1 }, { unique: true, sparse: true });
