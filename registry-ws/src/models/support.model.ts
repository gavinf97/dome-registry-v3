import { Schema, Types } from 'mongoose';

/** The id is the SHA-256 of the cookie value. The cookie value itself is never stored. */
export interface Session {
  _id: string;
  accountId: Types.ObjectId;
  identity: { issuer: string; subject: string };
  csrfHash: string;
  createdAt: Date;
  expiresAt: Date;
  signature: string;
}

export interface ApiToken {
  _id: Types.ObjectId;
  accountId: Types.ObjectId;
  name: string;
  tokenHash: string;
  scope: 'drafts';
  createdAt: Date;
  expiresAt: Date;
  lastUsedAt?: Date;
  revokedAt?: Date;
  signature: string;
}

/** Append only. Each event holds the hash of the one before it for the same entry. */
export interface AuditEvent {
  _id: Types.ObjectId;
  /** An entry id, or "account:<id>" or "journal:<id>" for other subjects. */
  stream: string;
  seq: number;
  at: Date;
  actorId: Types.ObjectId | null;
  actorRole: 'owner' | 'curator' | 'admin' | 'system';
  viaToken?: boolean;
  action: string;
  revisionId?: Types.ObjectId;
  changedFields: string[];
  reason?: string;
  scoreBefore?: number;
  scoreAfter?: number;
  detail?: Record<string, unknown>;
  isPublic: boolean;
  previousHash: string;
  hash: string;
}

export interface Note {
  _id: Types.ObjectId;
  entryId: Types.ObjectId;
  authorId: Types.ObjectId;
  audience: 'reviewers' | 'owner';
  text: string;
  createdAt: Date;
}

export interface MailJob {
  _id: Types.ObjectId;
  /** Stops the same alert being queued twice. */
  key: string;
  to: string;
  template: string;
  data: Record<string, string>;
  state: 'queued' | 'sent' | 'blocked' | 'failed';
  attempts: number;
  nextAttemptAt: Date;
  createdAt: Date;
  sentAt?: Date;
  lastError?: string;
}

/** Something odd in the paper. Never words from it. */
export interface CopilotWarning {
  code: string;
  document: number;
  page: number | null;
}

/** A record that a run happened. Holds no key, no paper text and no answers. */
export interface CopilotRun {
  _id: Types.ObjectId;
  accountId: Types.ObjectId;
  entryId?: Types.ObjectId;
  /** Missing on runs from before details existed, which were all answers runs. */
  task?: 'answers' | 'details';
  provider: string;
  model: string;
  /** The host that was called, for an own model. Never the whole address. */
  host?: string;
  ownKey: boolean;
  promptVersion: string;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  consentVersion: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  /** Shown to the people who review the entry. */
  warnings?: CopilotWarning[];
  startedAt: Date;
  finishedAt?: Date;
}

/** Answers or details a run sent, kept until they expire so that a closed page loses nothing. */
export interface CopilotAnswers {
  /** The id of the run. */
  _id: Types.ObjectId;
  accountId: Types.ObjectId;
  entryId: Types.ObjectId;
  answers: Record<string, unknown>[];
  /** Filled by a details run in place of `answers`. */
  details?: Record<string, unknown>[];
  /** What the final check of pipeline 2 found. */
  reviews?: Record<string, unknown>[];
  /** Title, authors, year and identifiers that are printed in the paper. */
  publication?: Record<string, unknown>[];
  expiresAt: Date;
}

/** One document per day. `reservedUsd` is raised before a call and corrected after it. */
export interface SpendDay {
  _id: string;
  reservedUsd: number;
}

export const CLAIM_REQUEST_STATES = ['open', 'approved', 'declined'] as const;
export type ClaimRequestState = (typeof CLAIM_REQUEST_STATES)[number];

/** A person asks an admin to give them an entry they cannot claim themselves. */
export interface ClaimRequest {
  _id: Types.ObjectId;
  entryId: Types.ObjectId;
  requestedBy: Types.ObjectId;
  message: string;
  state: ClaimRequestState;
  createdAt: Date;
  decidedBy?: Types.ObjectId;
  decidedAt?: Date;
  /** Given when the request is declined. */
  reason?: string;
}

export const SESSION_MODEL = 'Session';
export const API_TOKEN_MODEL = 'ApiToken';
export const AUDIT_MODEL = 'AuditEvent';
export const NOTE_MODEL = 'Note';
export const MAIL_MODEL = 'MailJob';
export const COPILOT_RUN_MODEL = 'CopilotRun';
export const COPILOT_ANSWERS_MODEL = 'CopilotAnswers';
export const SPEND_DAY_MODEL = 'SpendDay';
export const CLAIM_REQUEST_MODEL = 'ClaimRequest';

const id = Schema.Types.ObjectId;
const opts = (collection: string) => ({ collection, strict: 'throw', versionKey: false }) as const;

export const sessionSchema = new Schema<Session>(
  {
    _id: String,
    accountId: { type: id, required: true },
    identity: { issuer: String, subject: String },
    csrfHash: { type: String, required: true },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    signature: { type: String, required: true },
  },
  opts('sessions'),
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ accountId: 1 });

export const apiTokenSchema = new Schema<ApiToken>(
  {
    accountId: { type: id, required: true },
    name: { type: String, required: true },
    tokenHash: { type: String, required: true },
    scope: { type: String, enum: ['drafts'], required: true },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    lastUsedAt: Date,
    revokedAt: Date,
    signature: { type: String, required: true },
  },
  opts('api_tokens'),
);
apiTokenSchema.index({ tokenHash: 1 }, { unique: true });

export const auditSchema = new Schema<AuditEvent>(
  {
    stream: { type: String, required: true },
    seq: { type: Number, required: true },
    at: { type: Date, required: true },
    actorId: { type: id, default: null },
    actorRole: { type: String, enum: ['owner', 'curator', 'admin', 'system'], required: true },
    viaToken: Boolean,
    action: { type: String, required: true },
    revisionId: id,
    changedFields: [String],
    reason: String,
    scoreBefore: Number,
    scoreAfter: Number,
    detail: Schema.Types.Mixed,
    isPublic: { type: Boolean, required: true },
    previousHash: { type: String, default: '' },
    hash: { type: String, required: true },
  },
  opts('audit_events'),
);
auditSchema.index({ stream: 1, seq: 1 }, { unique: true });

export const noteSchema = new Schema<Note>(
  {
    entryId: { type: id, required: true },
    authorId: { type: id, required: true },
    audience: { type: String, enum: ['reviewers', 'owner'], required: true },
    text: { type: String, required: true },
    createdAt: { type: Date, required: true },
  },
  opts('notes'),
);
noteSchema.index({ entryId: 1, createdAt: 1 });

export const mailSchema = new Schema<MailJob>(
  {
    key: { type: String, required: true },
    to: { type: String, required: true },
    template: { type: String, required: true },
    data: { type: Schema.Types.Mixed, default: {} },
    state: { type: String, enum: ['queued', 'sent', 'blocked', 'failed'], default: 'queued' },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, required: true },
    createdAt: { type: Date, required: true },
    sentAt: Date,
    lastError: String,
  },
  opts('mail_outbox'),
);
mailSchema.index({ key: 1 }, { unique: true });
mailSchema.index({ state: 1, nextAttemptAt: 1 });

export const copilotRunSchema = new Schema<CopilotRun>(
  {
    accountId: { type: id, required: true },
    entryId: id,
    task: { type: String, enum: ['answers', 'details'] },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    host: String,
    ownKey: { type: Boolean, required: true },
    promptVersion: { type: String, required: true },
    state: { type: String, enum: ['running', 'done', 'failed', 'cancelled'], required: true },
    consentVersion: { type: String, required: true },
    inputTokens: Number,
    outputTokens: Number,
    costUsd: Number,
    warnings: {
      type: [{ _id: false, code: String, document: Number, page: Number }],
      default: undefined,
    },
    startedAt: { type: Date, required: true },
    finishedAt: Date,
  },
  opts('copilot_runs'),
);
copilotRunSchema.index({ accountId: 1, startedAt: -1 });

export const copilotAnswersSchema = new Schema<CopilotAnswers>(
  {
    _id: id,
    accountId: { type: id, required: true },
    entryId: { type: id, required: true },
    answers: { type: [Schema.Types.Mixed], default: [] },
    details: { type: [Schema.Types.Mixed], default: undefined },
    reviews: { type: [Schema.Types.Mixed], default: undefined },
    publication: { type: [Schema.Types.Mixed], default: undefined },
    expiresAt: { type: Date, required: true },
  } as never,
  opts('copilot_answers'),
);
copilotAnswersSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
copilotAnswersSchema.index({ accountId: 1, entryId: 1 });

export const spendDaySchema = new Schema<SpendDay>(
  { _id: String, reservedUsd: { type: Number, default: 0 } },
  opts('spend_days'),
);

export const claimRequestSchema = new Schema<ClaimRequest>(
  {
    entryId: { type: id, required: true },
    requestedBy: { type: id, required: true },
    message: { type: String, default: '' },
    state: { type: String, enum: CLAIM_REQUEST_STATES, default: 'open' },
    createdAt: { type: Date, required: true },
    decidedBy: id,
    decidedAt: Date,
    reason: String,
  },
  opts('claim_requests'),
);
// One open request for each person and entry.
claimRequestSchema.index(
  { requestedBy: 1, entryId: 1 },
  { unique: true, partialFilterExpression: { state: 'open' } },
);
claimRequestSchema.index({ state: 1, createdAt: -1 });
