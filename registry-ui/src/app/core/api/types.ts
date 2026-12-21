/** The interface in contracts/api-outline.md, in TypeScript. */
export type RevisionState =
  'draft' | 'submitted' | 'published' | 'rejected' | 'superseded';
export type PublicStatus =
  'draft' | 'submitted' | 'published' | 'rejected' | 'removed';
export type AnswerSource =
  'manual' | 'copilot' | 'agent_skill' | 'curator' | 'v1_import' | 'wizard';
export type SectionKey = 'dataset' | 'optimization' | 'model' | 'evaluation';
export type Authorship = 'ai' | 'human';
export type FlagKind = 'retracted' | 'concern' | 'other';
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

/** A notice on a released entry. The entry and its answers stay. */
export interface Flag {
  kind: FlagKind;
  at: string;
  reason: string;
  role: string;
  by?: Person;
}

/** What stays of an entry whose answers were removed. */
export interface Tombstone {
  id: string;
  publication?: Publication;
  removed: { at: string; reason: string; role: string; by?: Person };
}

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
  /** Where the model was called, for a model that the person chose. */
  host?: string;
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
  /** "ai" when a tool drafted any answer or detail, or when an import is marked or counted so. */
  authorship: Authorship;
  flag?: Flag;
  /** Only when the DOI can be followed. */
  doiUrl?: string;
  publishedAt: string | null;
  updatedAt: string;
  version: number;
  /** Only in a search, when the title, authors and journal do not hold all the words. */
  matchedIn?: 'answers';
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
  /** Paths of the fields that the score does not count. */
  unreported: string[];
  details: Details;
  detailsVersion: string;
  /** By path, and by `path#key` for details. */
  provenance: Record<string, Answer>;
  versions: VersionSummary[];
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

/** own: the person can edit it. claimable: they can claim it now. other: they can ask an admin for it. */
export type DuplicateRelation = 'own' | 'claimable' | 'other';

export interface DuplicateRef {
  id: string;
  title: string;
  relation: DuplicateRelation;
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
  /** A reviewer sent it back to draft. */
  returned?: { at: string; from: Person; text: string };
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
  /** Other spellings that were searched too. */
  search?: { also: string[] };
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
  meanScore: number;
  authorship: Record<Authorship, number>;
  authorshipByYear: { year: string; ai: number; human: number }[];
  meanByYear: { year: string; mean: number; entries: number }[];
  topJournals: { id: string; name: string; entries: number; meanScore: number; usesRegistry: boolean }[];
  generated: string;
}

export interface JournalStats {
  entries: number;
  meanScore: number;
  authorship: Record<Authorship, number>;
  byYear: { year: string; ai: number; human: number }[];
  bySection: Stats['bySection'];
  generated: string;
}

/** What DOME Observatory says about the paper of an entry. */
export interface ObservatoryPaper {
  url: string;
  classification: 'positive' | 'negative' | 'undetermined';
  domain?: string;
  fields: string[];
  topics: string[];
  learning: string[];
  modelFamilies: string[];
  modelTypes: string[];
  modelUse: string[];
}

export interface Journal {
  id: string;
  name: string;
  abbreviation?: string;
  issns: string[];
  kind: JournalKind;
  active: boolean;
  entries: number;
  /** The journal asks for DOME Registry entries when it publishes. */
  usesRegistry: boolean;
  /** The exact name in DOME Observatory, when the journal is there. */
  observatoryName?: string;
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
  identities: { provider: string; linkedAt: string; issuer: string; subject: string }[];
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

export type ClaimRequestState = 'open' | 'approved' | 'declined';

/** A person's own request to take over an entry. */
export interface MyClaimRequest {
  id: string;
  entry: { id: string; title: string };
  state: ClaimRequestState;
  createdAt: string;
  decidedAt?: string;
  /** Why it was declined. */
  reason?: string;
}

/** A request as an admin sees it. The hints decide nothing. */
export interface ClaimRequest {
  id: string;
  state: ClaimRequestState;
  createdAt: string;
  message: string;
  decidedAt?: string;
  decidedBy?: { id: string; name: string };
  reason?: string;
  requester: { id: string; name: string; orcid: string | null };
  entry: {
    id: string;
    title: string;
    authors: string;
    owner: { id: string; name: string } | null;
    locked: boolean;
    removed: boolean;
  } | null;
  hints: { nameInAuthors: boolean; orcidInAuthors: boolean; orcidIsV1Owner: boolean };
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
  /** Other entries for the same paper that the reviewer may see. */
  duplicateOf: { id: string }[];
  /** The paper had another entry when this copy was sent. */
  possibleDuplicate: boolean;
  /** Only with possibleDuplicate. */
  submitterIsAuthor?: boolean;
  aiAnswers: number;
  removalRequested?: { reason: string };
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
  /** The paper had another entry when this copy was sent. */
  duplicateMark?: { submitterIsAuthor: boolean };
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
  isAdmin: boolean;
  curatorOf: JournalRef[];
  entries: number;
}

export interface AdminLogin {
  provider: string;
  issuer: string;
  subject: string;
  linkedAt: string;
  /** False when the row was not written by this server. */
  valid: boolean;
}

export interface AdminAccountDetail {
  account: AdminAccount;
  logins: AdminLogin[];
  grants: (Grant & { journal: JournalRef })[];
  entries: MyEntry[];
  activity: (TrailEvent & { stream: string; entry?: string })[];
}

export interface AdminOverview {
  entries: Record<'draft' | 'submitted' | 'rejected' | 'published' | 'removed' | 'flagged', number>;
  oldestWaitingDays: number | null;
  removalRequests: number;
  openJournalRequests: number;
  openClaimRequests: number;
  accounts: number;
  newAccounts30d: number;
  suspended: number;
  admins: number;
  curators: number;
  activity: (TrailEvent & { stream: string; entry?: string })[];
  copilot: { runsToday: number; runs30d: number; failed30d: number; spentTodayUsd: number; capUsd: number };
  mail: { waiting: number; failed: number; blocked: number; lastSentAt: string | null; mode: string };
  generated: string;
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

/** The models the Registry pays for, in the order the page shows them. */
export type BuiltinId = 'deepseek' | 'ai4eosc';

export interface CopilotOptions {
  builtins: {
    id: BuiltinId;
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
  }[];
  ownModel: {
    presets: {
      id: string;
      label: string;
      baseUrl: string;
      keyUrl: string;
      modelsUrl: string;
      /** Shown before "More providers" is opened. */
      main?: boolean;
      /** Names to pick from. Any other name can be typed. */
      models?: string[];
    }[];
    /** False when the relay is not running. Then only the hosts of the presets can be used. */
    customHosts: boolean;
    disclosure: string[];
  };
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
  kind: 'wrong' | 'unsupported' | 'contradiction' | 'repeated' | 'wrong_field' | 'missed' | 'other_model';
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
  /** The prompts used, such as `large@1.0.0`. Older runs have other forms. */
  promptVersion?: string;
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

/** One way Copilot drafts, with the version of its prompts, from `GET /api/copilot/modes`. */
export interface CopilotMode {
  id: string;
  label: string;
  version: string;
}

export type CopilotEvent =
  | { type: 'started'; runId: string; model: string; promptVersion: string; pages: number; characters: number }
  | { type: 'stage'; stage: 'reading' | 'indexing' | 'checking' | 'drafting' | 'reviewing'; message: string }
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
