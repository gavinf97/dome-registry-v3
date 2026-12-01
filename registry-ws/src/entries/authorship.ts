import { REGISTRY_JOURNALS } from '../journals/registry-journals';
import type { Entry, Revision } from '../models';
import { isDrafted } from '../schema-document/submission-rules';

/**
 * How a version was written. "ai" when a tool drafted any answer or detail in it. An import from v1
 * without a record counts as human when it is for a journal that wrote its entries by hand, and as
 * AI assisted otherwise. The stored mark stays empty, so exports do not repeat the rule as a fact.
 */
export const AUTHORSHIPS = ['ai', 'human'] as const;
export type Authorship = (typeof AUTHORSHIPS)[number];

const BY_HAND = ['gigascience', 'gigascience database', 'gigabyte', 'gigabyte (hong kong, china)'];
/** Removed from both ends of a journal name. Some imports hold a stray asterisk. */
const EDGES = ' *\t\n\r\u00a0';
const AROUND = /^[ *\t\n\r\u00a0]+|[ *\t\n\r\u00a0]+$/g;

const isByHand = (journal: unknown): boolean =>
  typeof journal === 'string' && BY_HAND.includes(journal.replace(AROUND, '').toLowerCase());

export function authorshipOf(
  entry: Pick<Entry, 'legacy' | 'isAiGenerated' | 'journalId'>,
  revision: Pick<Revision, 'provenance'> & { publication?: Partial<Revision['publication']> },
): Authorship {
  if (Object.values(revision.provenance ?? {}).some(isDrafted)) return 'ai';
  if (!entry.legacy) return 'human';
  if (typeof entry.isAiGenerated === 'boolean') return entry.isAiGenerated ? 'ai' : 'human';
  const byHand =
    REGISTRY_JOURNALS.includes(entry.journalId ?? '') ||
    isByHand(revision.publication?.journal) ||
    isByHand(entry.legacy.journalText);
  return byHand ? 'human' : 'ai';
}

/** Types are checked first, because MongoDB refuses to trim or lower anything but text. */
const isByHandAt = (path: string) => ({
  $cond: [
    { $eq: [{ $type: path }, 'string'] },
    { $in: [{ $toLower: { $trim: { input: path, chars: EDGES } } }, BY_HAND] },
    false,
  ],
});

/** The same rule inside the database, for an entry with its revision at `path`. */
export const authorshipAt = (path: string) => {
  const provenance = `$${path}.provenance`;
  const sources = {
    $map: { input: { $objectToArray: provenance }, as: 'p', in: '$$p.v.source' },
  };
  const isObject = { $eq: [{ $type: provenance }, 'object'] };
  const drafted = {
    $cond: [
      isObject,
      { $gt: [{ $size: { $setIntersection: [sources, ['copilot', 'agent_skill']] } }, 0] },
      false,
    ],
  };
  return {
    $switch: {
      branches: [
        { case: drafted, then: 'ai' },
        { case: { $ne: [{ $type: '$legacy' }, 'object'] }, then: 'human' },
        { case: { $eq: ['$isAiGenerated', true] }, then: 'ai' },
        { case: { $eq: ['$isAiGenerated', false] }, then: 'human' },
        { case: { $in: ['$journalId', REGISTRY_JOURNALS] }, then: 'human' },
        { case: isByHandAt(`$${path}.publication.journal`), then: 'human' },
        { case: isByHandAt('$legacy.journalText'), then: 'human' },
      ],
      default: 'ai',
    },
  };
};
