import type { PipelineStage } from 'mongoose';
import { revisionSchema } from '../models';
import type { Entry, Revision } from '../models';

export type PublicRow = Entry & { revision: Revision };

const REVISIONS = String(revisionSchema.get('collection'));

/** Entries in the public lists, each with its published revision. Reads follow the pointer only. */
export function publicEntries(match: PipelineStage.Match['$match'] = {}): PipelineStage[] {
  return [
    {
      $match: {
        publishedRevisionId: { $type: 'objectId' },
        withdrawn: { $exists: false },
        purgedAt: { $exists: false },
        ...match,
      },
    },
    {
      $lookup: {
        from: REVISIONS,
        localField: 'publishedRevisionId',
        foreignField: '_id',
        as: 'revision',
      },
    },
    { $unwind: '$revision' },
    { $match: { 'revision.hidden': { $exists: false } } },
  ];
}
