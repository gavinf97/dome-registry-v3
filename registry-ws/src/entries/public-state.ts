import type { Entry, Revision, RevisionState } from '../models';
import type { PublicStatus, WireState } from './dto/views';

/** Old rows hold `changes_requested`, which is a draft that came back with a message. */
export const wireState = (state: RevisionState): WireState =>
  state === 'changes_requested' ? 'draft' : state;

const OPEN: ReadonlySet<PublicStatus | WireState> = new Set(['draft', 'submitted', 'rejected']);

/**
 * Where an entry stands. `open` is its working copy, which people who may see it are shown first.
 * It is left out for the public, for whom a released entry stays released meanwhile.
 */
export function publicState(
  entry: Pick<Entry, 'withdrawn' | 'publishedRevisionId'>,
  open?: Pick<Revision, 'state'> | null,
): PublicStatus {
  if (entry.withdrawn) return 'removed';
  const state = open && wireState(open.state);
  if (state && OPEN.has(state)) return state as PublicStatus;
  return entry.publishedRevisionId ? 'published' : 'draft';
}

const isSet = (path: string) => ({ $gt: [path, null] });

/** The same rule inside the database, for an entry with its open copy at `path`. */
export const publicStateAt = (path: string) => {
  const state = { $cond: [isSet('$workingRevisionId'), `$${path}.state`, null] };
  return {
    $switch: {
      branches: [
        { case: isSet('$withdrawn'), then: 'removed' },
        { case: { $in: [state, ['draft', 'changes_requested']] }, then: 'draft' },
        { case: { $eq: [state, 'submitted'] }, then: 'submitted' },
        { case: { $eq: [state, 'rejected'] }, then: 'rejected' },
        { case: isSet('$publishedRevisionId'), then: 'published' },
      ],
      default: 'draft',
    },
  };
};
