import { Schema, Types } from 'mongoose';
import { Details } from '../details/types';
import { DomeContent } from '../scoring/fields';
import { DomeScore } from '../scoring/score';

/** `changes_requested` is on old rows only. It is read as a draft and never written again. */
export const REVISION_STATES = [
  'draft',
  'submitted',
  'changes_requested',
  'published',
  'rejected',
  'superseded',
] as const;
export type RevisionState = (typeof REVISION_STATES)[number];

export interface Publication {
  title: string;
  authors: string;
  journal: string;
  year: string;
  doi: string;
  pmid: string;
  pmcid: string;
  tags: string[];
  /** Author ORCID iDs in the bare form, when Europe PMC or Crossref give them. Never typed. */
  authorOrcids?: string[];
}

export type AnswerSource =
  'manual' | 'copilot' | 'agent_skill' | 'curator' | 'v1_import' | 'wizard';

/** Where one answer came from, keyed by a path such as "dataset/provenance". */
export interface AnswerProvenance {
  source: AnswerSource;
  acceptedBy?: Types.ObjectId;
  acceptedAt?: Date;
  runId?: Types.ObjectId;
  model?: string;
  /** The host that drafted it, when a person used their own model. */
  host?: string;
  promptVersion?: string;
  quote?: string;
  page?: number;
  quoteVerified?: boolean;
  edited?: boolean;
}

/** One saved state of an entry. Immutable once it leaves draft. */
export interface Revision {
  _id: Types.ObjectId;
  entryId: Types.ObjectId;
  state: RevisionState;
  /** Set on publication: 1, 2, 3. */
  versionNumber?: number;
  schemaVersion: string;
  publication: Publication;
  content: DomeContent;
  /** Optional details beside the answers. Missing on revisions from before they existed. */
  details?: Details;
  /** Keyed by a path for an answer and by path#key for a detail. */
  provenance: Record<string, AnswerProvenance>;
  score: DomeScore;
  changeNote: string;
  basedOn?: Types.ObjectId;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
  submittedAt?: Date;
  decidedBy?: Types.ObjectId;
  decidedAt?: Date;
  publishedAt?: Date;
  hidden?: { by: Types.ObjectId; at: Date; reason: string };
  /**
   * Set when it was sent: other entries for the same paper, released or waiting for review,
   * whoever sent them. For reviewers only.
   */
  possibleDuplicateOf?: Types.ObjectId[];
  /** The sender ticked that they are an author of the paper. */
  submitterIsAuthor?: boolean;
  /** Increases on each draft save. A save must name the value it read. */
  rev: number;
}

export const FLAG_KINDS = ['retracted', 'concern', 'other'] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

/** Who made a change that the public sees, and why. `role` is missing on old rows. */
export interface PublicMark {
  by: Types.ObjectId;
  at: Date;
  reason: string;
  role?: string;
}

export interface Entry {
  _id: Types.ObjectId;
  /** Public id in URLs and citations. Never changes. */
  shortid: string;
  uuid: string;
  ownerId: Types.ObjectId | null;
  journalId: string | null;
  journalSource: 'identifier' | 'admin' | 'import' | 'none';
  publishedRevisionId: Types.ObjectId | null;
  workingRevisionId: Types.ObjectId | null;
  publishedVersions: number;
  /** First time it was sent for review. Curators see it from then on. */
  sentAt?: Date;
  /** Set while the entry is removed. Its answers are kept and not shown. */
  withdrawn?: PublicMark;
  /** A notice on a released entry. The answers stay public. */
  flag?: PublicMark & { kind: FlagKind };
  purgedAt?: Date;
  locked: boolean;
  assignedTo?: Types.ObjectId;
  /** The owner asked for the entry to be flagged or removed. */
  withdrawalRequested?: { by: Types.ObjectId; at: Date; reason: string };
  /** What stays public of a purged entry. */
  tombstone?: { publication?: Publication };
  isAiGenerated: boolean | null;
  normalised: { doi?: string; pmid?: string; pmcid?: string };
  legacy?: {
    v1Id: string;
    sourceHash: string;
    ownerOrcid?: string;
    journalText?: string;
    score?: number | null;
    /** The ratio the v1 list endpoint returned. */
    listScore?: number | null;
    created?: Date;
    updated?: Date;
  };
  /** Increases on each pointer or status change. Used for compare and set. */
  rev: number;
  createdAt: Date;
  updatedAt: Date;
}

export const ENTRY_MODEL = 'Entry';
export const REVISION_MODEL = 'Revision';

const mixed = { type: Schema.Types.Mixed };
const actorReasonFields = {
  by: { type: Schema.Types.ObjectId, required: true },
  at: { type: Date, required: true },
  reason: { type: String, required: true },
};
const actorReason = new Schema(actorReasonFields, { _id: false });
const publicMark = new Schema({ ...actorReasonFields, role: String }, { _id: false });
const flag = new Schema(
  {
    ...actorReasonFields,
    role: String,
    kind: { type: String, enum: FLAG_KINDS, required: true },
  },
  { _id: false },
);

export const entrySchema = new Schema<Entry>(
  {
    shortid: { type: String, required: true, immutable: true },
    uuid: { type: String, required: true, immutable: true },
    ownerId: { type: Schema.Types.ObjectId, default: null },
    journalId: { type: String, default: null },
    journalSource: {
      type: String,
      enum: ['identifier', 'admin', 'import', 'none'],
      default: 'none',
    },
    publishedRevisionId: { type: Schema.Types.ObjectId, default: null },
    workingRevisionId: { type: Schema.Types.ObjectId, default: null },
    publishedVersions: { type: Number, default: 0 },
    sentAt: Date,
    withdrawn: publicMark,
    flag,
    withdrawalRequested: actorReason,
    tombstone: { type: new Schema({ publication: mixed }, { _id: false }) },
    purgedAt: Date,
    locked: { type: Boolean, default: false },
    assignedTo: Schema.Types.ObjectId,
    isAiGenerated: { type: Boolean, default: null },
    normalised: { doi: String, pmid: String, pmcid: String },
    legacy: {
      type: new Schema(
        {
          v1Id: String,
          sourceHash: String,
          ownerOrcid: String,
          journalText: String,
          score: Number,
          listScore: Number,
          created: Date,
          updated: Date,
        },
        { _id: false },
      ),
    },
    rev: { type: Number, default: 0 },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  { collection: 'entries', strict: 'throw', versionKey: false, minimize: false },
);
entrySchema.index({ shortid: 1 }, { unique: true });
entrySchema.index({ uuid: 1 }, { unique: true });
entrySchema.index({ 'legacy.v1Id': 1 }, { unique: true, sparse: true });
entrySchema.index({ ownerId: 1, updatedAt: -1 });
entrySchema.index({ journalId: 1, updatedAt: -1 });
// Not unique. Two entries for one paper are reported to a person and never refused.
entrySchema.index({ 'normalised.doi': 1 }, { sparse: true });
entrySchema.index({ 'normalised.pmid': 1 }, { sparse: true });
entrySchema.index({ 'normalised.pmcid': 1 }, { sparse: true });

export const revisionSchema = new Schema<Revision>(
  {
    entryId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    state: { type: String, enum: REVISION_STATES, required: true },
    versionNumber: Number,
    schemaVersion: { type: String, required: true },
    publication: { ...mixed, required: true },
    content: { ...mixed, required: true },
    details: { ...mixed, default: {} },
    provenance: { ...mixed, default: {} },
    score: { ...mixed, required: true },
    changeNote: { type: String, default: '' },
    basedOn: Schema.Types.ObjectId,
    createdBy: { type: Schema.Types.ObjectId, default: null },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
    submittedAt: Date,
    decidedBy: Schema.Types.ObjectId,
    decidedAt: Date,
    publishedAt: Date,
    hidden: actorReason,
    possibleDuplicateOf: { type: [Schema.Types.ObjectId], default: undefined },
    submitterIsAuthor: Boolean,
    rev: { type: Number, default: 0 },
  },
  { collection: 'revisions', strict: 'throw', versionKey: false, minimize: false },
);
revisionSchema.index({ entryId: 1, createdAt: -1 });
revisionSchema.index(
  { entryId: 1, versionNumber: 1 },
  { unique: true, partialFilterExpression: { versionNumber: { $exists: true } } },
);
revisionSchema.index({ state: 1, submittedAt: 1 });
revisionSchema.index({ 'publication.authorOrcids': 1 }, { sparse: true });
