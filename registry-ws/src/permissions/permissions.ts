/**
 * Every permission decision in the service. Controllers call `can()` and do not look at roles.
 * The table in docs/decisions/0002-permissions.md is the same table in words.
 */
export type Action =
  | 'entry.readUnpublished'
  | 'entry.edit'
  | 'entry.submit'
  | 'entry.deleteDraft'
  | 'entry.approve'
  | 'entry.return'
  | 'entry.reject'
  | 'entry.correct'
  | 'entry.flag'
  | 'entry.remove'
  | 'entry.requestRemoval'
  | 'version.hide'
  | 'version.restore'
  | 'entry.lock'
  | 'entry.transfer'
  | 'entry.setJournal'
  | 'entry.purge'
  | 'entry.note'
  | 'entry.assign'
  | 'queue.read'
  | 'journal.manage'
  | 'grant.manage'
  | 'account.manage'
  | 'audit.read'
  | 'claim.review';

export interface Actor {
  accountId: string;
  isAdmin: boolean;
  /** Journals with a live, correctly signed grant. */
  curatorOf: readonly string[];
  /** Set when the request used a personal API token. */
  viaToken?: boolean;
  suspended?: boolean;
}

export interface EntryFacts {
  ownerId: string | null;
  journalId: string | null;
  locked: boolean;
  purged?: boolean;
  /** True while its answers are out of public view. */
  removed?: boolean;
  /** True once the author has sent it for review, or it has been published. */
  sent: boolean;
}

const ADMIN_ONLY: ReadonlySet<Action> = new Set([
  'entry.remove',
  'entry.lock',
  'entry.transfer',
  'entry.setJournal',
  'entry.purge',
  'entry.assign',
  'journal.manage',
  'grant.manage',
  'account.manage',
  'audit.read',
  'claim.review',
]);
const OWNER: ReadonlySet<Action> = new Set([
  'entry.readUnpublished',
  'entry.edit',
  'entry.submit',
  'entry.deleteDraft',
  'entry.requestRemoval',
]);
const CURATOR: ReadonlySet<Action> = new Set([
  'entry.readUnpublished',
  'entry.approve',
  'entry.return',
  'entry.reject',
  'entry.correct',
  'entry.flag',
  'version.hide',
  'version.restore',
  'entry.note',
]);
/** A curator may not decide on their own entry. An admin may, and the trail shows it. */
const NOT_OWN: ReadonlySet<Action> = new Set([
  'entry.approve',
  'entry.reject',
  'entry.correct',
  'entry.flag',
]);
/** A locked entry can only be read, unlocked, or handled by an admin. */
const BLOCKED_BY_LOCK: ReadonlySet<Action> = new Set([
  'entry.edit',
  'entry.submit',
  'entry.deleteDraft',
  'entry.approve',
  'entry.correct',
  'version.restore',
]);
/** A removed entry must be restored first. Nobody can change or publish it meanwhile. */
const BLOCKED_BY_REMOVAL: ReadonlySet<Action> = new Set([
  'entry.edit',
  'entry.submit',
  'entry.approve',
  'entry.correct',
  'version.restore',
]);
const TOKEN_ALLOWED: ReadonlySet<Action> = new Set(['entry.readUnpublished', 'entry.edit']);

export function can(actor: Actor | null, action: Action, entry?: EntryFacts): boolean {
  if (!actor || actor.suspended) return false;
  if (actor.viaToken && !TOKEN_ALLOWED.has(action)) return false;
  if (action === 'queue.read') return actor.isAdmin || actor.curatorOf.length > 0;
  if (ADMIN_ONLY.has(action)) return actor.isAdmin;
  if (!entry || entry.purged) return false;

  const owns = entry.ownerId !== null && entry.ownerId === actor.accountId;
  if (NOT_OWN.has(action) && owns && !actor.isAdmin) return false;
  if (entry.locked && BLOCKED_BY_LOCK.has(action)) return false;
  if (entry.removed && BLOCKED_BY_REMOVAL.has(action)) return false;
  // A token acts for its owner and never uses that person's curator or admin rights.
  if (actor.viaToken) return owns && OWNER.has(action);
  if (actor.isAdmin) return OWNER.has(action) || CURATOR.has(action);
  if (owns && OWNER.has(action)) return true;
  return (
    entry.sent &&
    entry.journalId !== null &&
    actor.curatorOf.includes(entry.journalId) &&
    CURATOR.has(action)
  );
}
