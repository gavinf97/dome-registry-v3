import { Answer, AnswerSource, FlagKind, PublicStatus, RevisionState } from '../api/types';

export interface StateLabel {
  text: string;
  tone: '' | 'is-positive' | 'is-caution' | 'is-danger' | 'is-navy';
  icon: string;
}

const STATES: Record<string, StateLabel> = {
  draft: { text: 'Draft', tone: '', icon: 'pencil-alt' },
  submitted: { text: 'Awaiting review', tone: 'is-caution', icon: 'clock' },
  published: { text: 'Released', tone: 'is-positive', icon: 'check-circle' },
  rejected: { text: 'Declined', tone: 'is-danger', icon: 'times-circle' },
  removed: { text: 'Removed', tone: 'is-danger', icon: 'trash' },
  superseded: { text: 'Replaced by a newer version', tone: '', icon: 'history' },
};

export function stateLabel(state: PublicStatus | RevisionState | string): StateLabel {
  return STATES[state] ?? { text: state, tone: '', icon: 'info' };
}

const FLAGS: Record<FlagKind, string> = { retracted: 'Retracted', concern: 'Concern', other: 'Note' };

export function flagLabel(kind: FlagKind): string {
  return FLAGS[kind];
}

const SOURCES: Record<AnswerSource, string> = {
  manual: 'Written by the author',
  copilot: 'Drafted by DOME Copilot',
  agent_skill: 'Drafted with the DOME agent skill',
  curator: 'Edited by a curator',
  v1_import: 'Imported from Registry v1',
  wizard: 'Written in the DOME Wizard',
};

export function isDrafted(answer: Answer | undefined): boolean {
  return answer?.source === 'copilot' || answer?.source === 'agent_skill';
}

/** The model behind a draft. One that the person chose is named with the host it was called at. */
export function modelName(answer: Answer | undefined): string {
  if (!answer?.model) return '';
  return answer.host ? `${answer.model} at ${answer.host}` : answer.model;
}

/** Who wrote an answer, and whether a person has checked a drafted one. */
export function sourceLabel(answer: Answer | undefined): string {
  if (!answer) return '';
  const base = SOURCES[answer.source] ?? 'Source not recorded';
  if (!isDrafted(answer)) return base;
  if (!answer.accepted) return `${base}. Not checked yet`;
  return answer.edited ? `${base}, then edited by a person` : `${base}, accepted by a person`;
}

/** Action names from the API's trail. Unknown ones are shown as plain words. */
const ACTIONS: Record<string, string> = {
  created: 'Started the entry',
  opened: 'Started a new version',
  saved: 'Saved changes',
  submitted: 'Sent for review',
  unsubmitted: 'Took back from review',
  discarded: 'Discarded a draft',
  published: 'Approved and released',
  returned: 'Returned to draft',
  flagged: 'Added a notice',
  unflagged: 'Took away the notice',
  removed: 'Removed the entry from public view',
  restored: 'Put the entry back in public view',
  'removal-requested': 'Asked for removal',
  'changes-requested': 'Asked for changes',
  rejected: 'Declined',
  corrected: 'Corrected the entry',
  withdrawn: 'Withdrew the entry',
  'withdrawal-requested': 'Asked for withdrawal',
  reinstated: 'Reinstated the entry',
  'version-hidden': 'Hid a version',
  'version-shown': 'Showed a version again',
  'version-restored': 'Started again from an earlier version',
  locked: 'Locked the entry',
  unlocked: 'Unlocked the entry',
  transferred: 'Changed the owner',
  'journal-set': 'Changed the journal',
  assigned: 'Assigned a reviewer',
  purged: 'Deleted the entry',
  imported: 'Imported from Registry v1',
  'message-sent': 'Wrote to the author',
  'note-added': 'Added a note for reviewers',
  'entry.claimed': 'Claimed the entry',
  'grant.given': 'Added a curator',
  'grant.revoked': 'Removed a curator',
  'journal.added': 'Added a journal',
  'journal.opened': 'Started a journal team',
  'journal.closed': 'Stopped a journal team',
  'journal.mailbox-set': 'Set the alert mailbox',
  'journal.mailbox-removed': 'Removed the alert mailbox',
  'journal-request.made': 'Asked for a journal',
  'journal-request.decided': 'Answered a journal request',
  'account.created': 'Made an account',
  'account.changed': 'Changed account details',
  'account.deleted': 'Deleted an account',
  'account.suspended': 'Suspended an account',
  'account.reinstated': 'Restored an account',
  'account.email_confirmed': 'Confirmed an email address',
  'account.identity_added': 'Added a login',
  'account.token_created': 'Made a token',
  'account.token_deleted': 'Removed a token',
};

export const KNOWN_ACTIONS: readonly [string, string][] = Object.entries(ACTIONS);

export function actionLabel(action: string): string {
  const known = ACTIONS[action];
  if (known) return known;
  const words = action
    .replace(/^[a-z-]+\./, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._-]/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One line from the extra facts of an event. Lists, objects and database ids are left out. */
export function detailLine(detail: Record<string, unknown> | undefined): string {
  return Object.entries(detail ?? {})
    .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
    .filter(([, value]) => !/^[0-9a-f]{24}$/.test(String(value)))
    .map(([key, value]) => `${key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}: ${value}`)
    .join(', ');
}

const ROLES: Record<string, string> = {
  owner: 'owner',
  admin: 'DOME admin',
  curator: 'journal curator',
  system: 'system',
};

export function roleLabel(role: string): string {
  return ROLES[role] ?? role;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
}
