/** The interface in contracts/api-outline.md, in TypeScript. */
export type RevisionState =
  'draft' | 'submitted' | 'changes_requested' | 'published' | 'rejected' | 'superseded';
export type PublicStatus =
  'draft' | 'submitted' | 'changes_requested' | 'published' | 'rejected' | 'withdrawn';
export type AnswerSource =
  'manual' | 'copilot' | 'agent_skill' | 'curator' | 'v1_import' | 'wizard';
export type SectionKey = 'dataset' | 'optimization' | 'model' | 'evaluation';
export type Authorship = 'ai' | 'human' | 'unknown';
export type Can = Record<string, boolean>;

export interface Person {
  id: string;
  name: string;
  orcid?: string;
}

export interface JournalRef {
  id: string;
  name: string;
}

export interface Publication {
  title: string;
  authors: string;
  journal: string;
  year: string;
  doi: string;
  pmid: string;
  pmcid: string;
  tags: string[];
}

export type Content = Record<SectionKey, Record<string, string>>;

export interface Score {
  version: number;
  total: number;
  max: number;
  sections: Record<string, { done: number; skip: number }>;
}

export interface Answer {
  source: AnswerSource;
  accepted: boolean;
  model?: string;
  promptVersion?: string;
  runId?: string;
  quote?: string | null;
  page?: number | null;
  quoteVerified?: boolean;
  edited?: boolean;
}

export interface EntrySummary {
  id: string;
  title: string;
  authors: string;
  journal: string;
  journalRef?: JournalRef;
  year: string;
  doi: string;
  score: Score;
  isAiGenerated: boolean | null;
  /** "ai" when a tool drafted any answer or detail. "unknown" when an import has no record. */
  authorship: Authorship;
  publishedAt: string | null;
  updatedAt: string;
  version: number;
}

export interface VersionSummary {
  version: number;
  publishedAt: string;
  by?: Person;
  changeNote: string;
  score: Score;
  schemaVersion: string;
  hidden: boolean;
  hiddenReason?: string;
}

export interface EntryDetail extends EntrySummary {
  status: PublicStatus;
  publication: Publication;
  content: Content;
  details: Details;
  detailsVersion: string;
  /** By path, and by `path#key` for details. */
  provenance: Record<string, Answer>;
  versions: VersionSummary[];
  withdrawn?: { at: string; reason: string };
  schemaVersion: string;
  owner?: Person;
  importedFromV1: boolean;
  can: Can;
}

export interface Message {
  id: string;
  at: string;
  from: Person;
  audience: 'reviewers' | 'owner';
  text: string;
}

export interface Problem {
  path: string;
  message: string;
}

export interface DuplicateRef {
  id: string;
  title: string;
}

export interface WorkingCopy {
  id: string;
  rev: number;
  state: RevisionState;
  publication: Publication;
  content: Content;
  details: Details;
  detailsVersion: string;
  /** By path, and by `path#key` for details. */
  provenance: Record<string, Answer>;
  score: Score;
  changeNote: string;
  journalRef?: JournalRef;
  journalSource: string;
  duplicates: DuplicateRef[];
  publishedVersion?: number;
  problems: Problem[];
  can: Can;
  messages: Message[];
}

export interface TrailEvent {
  seq: number;
  at: string;
  actor: Person | null;
  role: string;
  action: string;
  version?: number;
  changedFields: string[];
  reason?: string;
  scoreBefore?: number;
  scoreAfter?: number;
  /** Extra facts for reviewers and admins. Never sent on the public trail. */
  detail?: Record<string, unknown>;
}

export interface Trail {
  events: TrailEvent[];
  intact: boolean;
}

export interface Page<T> {
  items: T[];
  total: number;
  skip: number;
  limit: number;
}

export interface EntryPage extends Page<EntrySummary> {
  facets: {
    journals: { id: string; name: string; count: number }[];
    /** Counted without the year filter. */
    years: { year: string; count: number }[];
    /** Counted without its own filter. */
    authorship: Record<Authorship, number>;
    /** The ends of the whole record, whatever the search. */
    yearRange: { from: string; to: string } | null;
  };
}

export interface FieldChange {
  path: string;
  before: string;
  after: string;
  changed: boolean;
}

export interface Comparison {
  from: VersionSummary;
  to: VersionSummary;
  fields: FieldChange[];
}

export interface Stats {
  entries: number;
  journals: number;
  byYear: { year: string; count: number }[];
  byScore: { score: number; count: number }[];
  bySection: {
    section: SectionKey;
    meanDone: number;
    fields: { field: string; reportedShare: number }[];
  }[];
  generated: string;
}

export interface Journal {
  id: string;
  name: string;
  abbreviation?: string;
  issns: string[];
  kind: JournalKind;
  active: boolean;
  entries: number;
  curators?: Person[];
}

export interface Account {
  id: string;
  name: string;
  showName: boolean;
  orcid?: string;
  email?: string;
  emailConfirmed: boolean;
  alerts: AlertChoice;
  identities: { provider: string; linkedAt: string }[];
  isAdmin: boolean;
  curatorOf: JournalRef[];
}

export type AlertChoice = 'immediate' | 'daily' | 'off';

export interface Me {
  account: Account | null;
  csrfToken?: string;
}

export interface Provider {
  id: string;
  label: string;
}

/** An entry from the earlier Registry that names the person's ORCID iD. */
export interface Claimable {
  id: string;
  title: string;
  authors: string;
  journal: string;
  year: string;
  doi: string;
  published: boolean;
}

export interface ClaimResult {
  claimed: string[];
  refused: string[];
}

export interface ApiToken {
  id: string;
  name: string;
  expiresAt: string;
  lastUsedAt?: string | null;
}

export interface Resolved {
  publication: Publication;
  journalRef?: JournalRef;
  journalStatus: 'resolved' | 'preprint' | 'unlisted' | 'none';
  openAccess: boolean;
  licence?: string;
  fullText: boolean;
  duplicates: DuplicateRef[];
}

export type DetailType = 'yes_no' | 'integer' | 'text' | 'text_list' | 'url_list' | 'licence_list';
/** A yes_no value is one of its four words. Lists hold at least one item. */
export type DetailValue = string | number | string[];
/** Only what is filled, by the path of the answer and the key of the detail. */
export type Details = Record<string, Record<string, DetailValue>>;

export interface DetailsSchema {
  version: string;
  types: {
    yes_no: { values: string[] };
    integer: { minimum: number; maximum: number };
    text: { maxLength: number };
    text_list: { maxItems: number; maxLength: number };
    url_list: { maxItems: number; maxLength: number; schemes: string[] };
    licence_list: { maxItems: number; maxLength: number };
  };
  groups: { path: string; details: { key: string; type: DetailType; label: string; help: string }[] }[];
}

/** Where a value came from, for an answer or a detail. */
export interface Origin {
  source?: 'manual' | 'copilot' | 'agent_skill';
  accepted?: boolean;
  runId?: string;
  quote?: string;
  page?: number;
  /** From the Copilot event. Goes back unchanged, or the server does not keep the evidence. */
  proof?: string;
}

export interface DetailPatch extends Origin {
  path: string;
  key: string;
  /** Null clears it. */
  value: DetailValue | null;
}

export interface AnswerPatch extends Origin {
  path: string;
  value: string;
}

export interface WorkingPatch {
  rev: number;
  publication?: Partial<Publication>;
  answers?: AnswerPatch[];
  details?: DetailPatch[];
  changeNote?: string;
}

export interface MyEntry extends EntrySummary {
  status: PublicStatus;
  rev: number;
  owned: true;
}

export interface QueueItem extends Omit<EntrySummary, 'authorship'> {
  status: PublicStatus;
  submittedAt: string | null;
  /** 0 when the entry is not waiting. */
  waitingDays: number;
  submitter: Person | null;
  assignedTo?: Person;
  duplicates: number;
  aiAnswers: number;
  withdrawalRequested?: { reason: string };
}

/** Entries in each state, for the other filters in use. */
export interface QueuePage extends Page<QueueItem> {
  counts: Record<string, number>;
}

export interface Reviewing {
  working: WorkingCopy;
  published?: EntryDetail;
  diff: FieldChange[];
  notes: Message[];
  trail: TrailEvent[];
  trailIntact: boolean;
  locked: boolean;
  copilotWarnings?: CopilotWarning[];
  assignedTo?: Person;
  can: Can;
}

export interface AdminAccount {
  id: string;
  name: string;
  orcid?: string;
  email?: string;
  emailConfirmed: boolean;
  suspended: boolean;
  providers: string[];
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AssignResult {
  id: string;
  ok: boolean;
  message?: string;
}

export interface AdminJournal extends Journal {
  alertMailbox?: string;
}

export interface Grant {
  id: string;
  journalId: string;
  account: Person;
  grantedBy: Person;
  grantedAt: string;
  endsAt?: string;
  revokedAt?: string;
  state: 'live' | 'ended' | 'revoked' | 'invalid';
  /** True when the grant gives rights while its journal is open for review. */
  valid: boolean;
}

export interface JournalRequest {
  id: string;
  name: string;
  issn?: string;
  url?: string;
  entryId?: string;
  requestedBy: Person;
  createdAt: string;
  state: JournalRequestState;
}

export type JournalRequestState = 'open' | 'added' | 'declined';
export type JournalKind = 'journal' | 'preprint' | 'other';

export interface AuditEvent extends TrailEvent {
  stream: string;
  /** The short id, when the stream is an entry. */
  entry?: string;
  intact: boolean;
}

export interface CopilotOptions {
  default: {
    provider: string;
    model: string;
    company: string;
    country: string;
    disclosure: string[];
    consentVersion: string;
    runsLeftToday: number;
    runsPerDay: number;
    available: boolean;
    reason?: string;
  };
  ownKey: { id: string; label: string; keyUrl: string; modelsUrl: string }[];
  maxPdfMb: number;
}

export interface KeptAnswer {
  path: string;
  value: string;
  quote: string | null;
  page: number | null;
  document: number;
  quoteVerified: boolean;
  proof: string;
}

export interface KeptDetail extends Omit<KeptAnswer, 'value'> {
  key: string;
  value: DetailValue;
}

export type Task = 'answers' | 'details';

/** A run as the API keeps it. Closing the page does not stop it. */
/** Something odd in a paper, and where. */
export interface CopilotWarning {
  text: string;
  pages: number[];
}

/** What the final check of all answers found. `changed` means the answer was replaced. */
export interface CopilotReview {
  kind: 'wrong' | 'unsupported' | 'contradiction' | 'repeated' | 'wrong_field' | 'missed';
  paths: string[];
  reason: string;
  changed: boolean;
}

/** Something printed in the paper about the paper itself. */
export interface FoundPublication {
  field: 'title' | 'authors' | 'year' | 'doi' | 'pmid' | 'pmcid';
  value: string;
  page: number | null;
}

export interface KeptRun {
  runId: string;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  model: string;
  startedAt: string;
  finishedAt?: string;
  /** When the kept answers are deleted. */
  expiresAt?: string;
  task: Task;
  /** For an answers run. */
  answers?: KeptAnswer[];
  /** For a details run. */
  details?: KeptDetail[];
  warnings?: CopilotWarning[];
  reviews?: CopilotReview[];
  publication?: FoundPublication[];
}

export type CopilotEvent =
  | { type: 'started'; runId: string; model: string; promptVersion: string; pages: number; characters: number }
  | { type: 'stage'; stage: 'reading' | 'checking' | 'drafting' | 'reviewing'; message: string }
  | { type: 'gate'; isMachineLearning: boolean; reason: string }
  | {
      type: 'answer';
      path: string;
      value: string;
      quote: string | null;
      page: number | null;
      document: number;
      quoteVerified: boolean;
      /** Added by the API. Proves that the answer and its evidence came from this run. */
      proof: string;
    }
  | ({ type: 'detail' } & KeptDetail)
  | { type: 'warning'; code: string; message: string; document: number; page: number | null }
  | ({ type: 'review' } & CopilotReview)
  | ({ type: 'publication' } & FoundPublication)
  | { type: 'progress'; done: number; total: number }
  | { type: 'usage'; inputTokens: number; outputTokens: number; costUsd: number | null }
  | { type: 'error'; code: string; message: string; fatal: boolean }
  | { type: 'done'; answers: number };
