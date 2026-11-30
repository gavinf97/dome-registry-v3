import { Answer, AnswerSource, PublicStatus, RevisionState } from '../api/types';

export interface StateLabel {
  text: string;
  tone: '' | 'is-positive' | 'is-caution' | 'is-danger' | 'is-navy';
}

const STATES: Record<string, StateLabel> = {
  draft: { text: 'Draft', tone: '' },
  submitted: { text: 'Awaiting review', tone: 'is-navy' },
  changes_requested: { text: 'Changes requested', tone: 'is-caution' },
  published: { text: 'Published', tone: 'is-positive' },
  rejected: { text: 'Declined', tone: 'is-danger' },
  withdrawn: { text: 'Withdrawn', tone: 'is-caution' },
  superseded: { text: 'Replaced by a newer version', tone: '' },
};

export function stateLabel(state: PublicStatus | RevisionState | string): StateLabel {
  return STATES[state] ?? { text: state, tone: '' };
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

/** Who wrote an answer, and whether a person has checked a drafted one. */
export function sourceLabel(answer: Answer | undefined): string {
  if (!answer) return '';
  const base = SOURCES[answer.source] ?? 'Source not recorded';
  if (!isDrafted(answer)) return base;
  if (!answer.accepted) return `${base}. Not checked yet`;
  return answer.edited ? `${base}, then edited by the author` : `${base}, accepted by the author`;
}

const ACTIONS: Record<string, string> = {
  created: 'Started the entry',
  saved: 'Saved changes',
  submitted: 'Sent for review',
  unsubmitted: 'Took back from review',
  discarded: 'Discarded a draft',
  approved: 'Approved and published',
  published: 'Published',
  changes_requested: 'Asked for changes',
  rejected: 'Declined',
  corrected: 'Corrected the entry',
  withdrawn: 'Withdrew the entry',
  withdrawal_requested: 'Asked for withdrawal',
  reinstated: 'Reinstated the entry',
  version_hidden: 'Hid a version',
  version_unhidden: 'Showed a version again',
  version_restored: 'Restored an earlier version',
  locked: 'Locked the entry',
  unlocked: 'Unlocked the entry',
  transferred: 'Changed the owner',
  journal_changed: 'Changed the journal',
  assigned: 'Assigned a reviewer',
  purged: 'Removed the entry',
  imported: 'Imported from Registry v1',
  claimed: 'Claimed the entry',
  copilot_run: 'Drafted answers with DOME Copilot',
  granted: 'Added a curator',
  grant_removed: 'Removed a curator',
  account_suspended: 'Suspended an account',
  account_restored: 'Restored an account',
};

export function actionLabel(action: string): string {
  const key = action.replace(/^(entry|version|journal|grant|account)\./, '').replaceAll('.', '_');
  const known = ACTIONS[action] ?? ACTIONS[action.replaceAll('.', '_')] ?? ACTIONS[key];
  if (known) return known;
  const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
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
