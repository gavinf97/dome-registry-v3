import type { Entry, Revision } from '../models';
import { isDrafted } from '../schema-document/submission-rules';

/**
 * How a version was written. "ai" when a tool drafted any answer or detail in it. "unknown" when an
 * import from v1 has no record, so nobody is told that a person wrote it.
 */
export const AUTHORSHIPS = ['ai', 'human', 'unknown'] as const;
export type Authorship = (typeof AUTHORSHIPS)[number];

export function authorshipOf(
  entry: Pick<Entry, 'legacy' | 'isAiGenerated'>,
  revision: Pick<Revision, 'provenance'>,
): Authorship {
  if (Object.values(revision.provenance ?? {}).some(isDrafted)) return 'ai';
  if (!entry.legacy) return 'human';
  if (entry.isAiGenerated === null || entry.isAiGenerated === undefined) return 'unknown';
  return entry.isAiGenerated ? 'ai' : 'human';
}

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
      ],
      default: 'unknown',
    },
  };
};
