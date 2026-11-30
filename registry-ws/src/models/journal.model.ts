import { Schema, Types } from 'mongoose';

/** The id is the NLM id, or "server:<name>" for a preprint server, or "local:<slug>". */
export interface Journal {
  _id: string;
  name: string;
  abbreviation?: string;
  issns: string[];
  aliases: string[];
  /** Lower-case, letters and digits only. Used for lookup. */
  keys: string[];
  kind: 'journal' | 'preprint' | 'other';
  /** True once an admin has opened the journal for delegated review. */
  active: boolean;
  alertMailbox?: string;
  listVersion: string;
}

/** Lets one account review for one journal. Ignored unless the signature is valid. */
export interface JournalGrant {
  _id: Types.ObjectId;
  accountId: Types.ObjectId;
  journalId: string;
  grantedBy: Types.ObjectId;
  grantedAt: Date;
  endsAt?: Date;
  revokedAt?: Date;
  revokedBy?: Types.ObjectId;
  signature: string;
}

export interface JournalRequest {
  _id: Types.ObjectId;
  name: string;
  issn?: string;
  url?: string;
  requestedBy: Types.ObjectId;
  entryId?: Types.ObjectId;
  state: 'open' | 'added' | 'declined';
  createdAt: Date;
}

export const JOURNAL_MODEL = 'Journal';
export const JOURNAL_GRANT_MODEL = 'JournalGrant';
export const JOURNAL_REQUEST_MODEL = 'JournalRequest';

export const journalSchema = new Schema<Journal>(
  {
    _id: String,
    name: { type: String, required: true },
    abbreviation: String,
    issns: [String],
    aliases: [String],
    keys: [String],
    kind: { type: String, enum: ['journal', 'preprint', 'other'], required: true },
    active: { type: Boolean, default: false },
    alertMailbox: String,
    listVersion: { type: String, required: true },
  },
  { collection: 'journals', strict: 'throw', versionKey: false },
);
journalSchema.index({ keys: 1 });
journalSchema.index({ issns: 1 });

export const journalGrantSchema = new Schema<JournalGrant>(
  {
    accountId: { type: Schema.Types.ObjectId, required: true },
    journalId: { type: String, required: true },
    grantedBy: { type: Schema.Types.ObjectId, required: true },
    grantedAt: { type: Date, required: true },
    endsAt: Date,
    revokedAt: Date,
    revokedBy: Schema.Types.ObjectId,
    signature: { type: String, required: true },
  },
  { collection: 'journal_grants', strict: 'throw', versionKey: false },
);
journalGrantSchema.index({ accountId: 1 });
journalGrantSchema.index({ journalId: 1 });

export const journalRequestSchema = new Schema<JournalRequest>(
  {
    name: { type: String, required: true },
    issn: String,
    url: String,
    requestedBy: { type: Schema.Types.ObjectId, required: true },
    entryId: Schema.Types.ObjectId,
    state: { type: String, enum: ['open', 'added', 'declined'], default: 'open' },
    createdAt: { type: Date, required: true },
  },
  { collection: 'journal_requests', strict: 'throw', versionKey: false },
);
