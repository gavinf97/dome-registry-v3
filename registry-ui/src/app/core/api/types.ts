/** The interface in contracts/api-outline.md, in TypeScript. */
export type RevisionState =
  'draft' | 'submitted' | 'changes_requested' | 'published' | 'rejected' | 'superseded';
export type PublicStatus =
  'draft' | 'submitted' | 'changes_requested' | 'published' | 'rejected' | 'withdrawn';
export type AnswerSource =
  'manual' | 'copilot' | 'agent_skill' | 'curator' | 'v1_import' | 'wizard';
export type SectionKey = 'dataset' | 'optimization' | 'model' | 'evaluation';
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
  detail?: string;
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
    years: { year: string; count: number }[];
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
  kind: string;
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

export interface AnswerPatch {
  path: string;
  value: string;
  source?: 'manual' | 'copilot' | 'agent_skill';
  accepted?: boolean;
  runId?: string;
  quote?: string;
  page?: number;
}

export interface WorkingPatch {
  rev: number;
  publication?: Partial<Publication>;
  answers?: AnswerPatch[];
  changeNote?: string;
}

export interface MyEntry extends EntrySummary {
  status: PublicStatus;
  rev: number;
  owned: true;
}

export interface QueueItem extends EntrySummary {
  status: PublicStatus;
  submittedAt: string;
  waitingDays: number;
  submitter: Person;
  assignedTo?: Person;
  duplicates: number;
  aiAnswers: number;
  withdrawalRequested?: { reason: string };
}

export interface Reviewing {
  working: WorkingCopy;
  published?: EntryDetail;
  diff: FieldChange[];
  notes: Message[];
  trail: TrailEvent[];
  can: Can;
  /** Not in the outline yet. The page works without them. */
  locked?: boolean;
  assignedTo?: Person;
}

export interface AdminAccount {
  id: string;
  name: string;
  orcid?: string;
  suspended: boolean;
  isAdmin?: boolean;
  curatorOf?: JournalRef[];
  entries?: number;
  createdAt?: string;
  lastSeenAt?: string;
}

export interface AdminJournal extends Journal {
  alertMailbox?: string;
}

export interface Grant {
  id: string;
  account: Person;
  grantedAt?: string;
  endsAt?: string | null;
  valid?: boolean;
}

export interface JournalRequest {
  id: string;
  name: string;
  issn?: string;
  url?: string;
  entryId?: string;
  requestedBy?: Person;
  at: string;
  state: 'open' | 'accepted' | 'declined';
}

export interface AuditEvent extends TrailEvent {
  stream: string;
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
    available: boolean;
    reason?: string;
  };
  ownKey: { id: string; label: string; models: string[]; keyUrl: string }[];
  maxPdfMb: number;
}

export type CopilotEvent =
  | { type: 'started'; runId: string; model: string; promptVersion: string; pages: number; characters: number }
  | { type: 'stage'; stage: 'reading' | 'checking' | 'drafting'; message: string }
  | { type: 'gate'; isMachineLearning: boolean; reason: string }
  | {
      type: 'answer';
      path: string;
      value: string;
      quote: string | null;
      page: number | null;
      document: number;
      quoteVerified: boolean;
    }
  | { type: 'progress'; done: number; total: number }
  | { type: 'usage'; inputTokens: number; outputTokens: number; costUsd: number | null }
  | { type: 'error'; code: string; message: string; fatal: boolean }
  | { type: 'done'; answers: number };
