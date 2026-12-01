import { GoneException } from '@nestjs/common';
import { Types } from 'mongoose';
import { FLAG_KINDS } from '../models';
import type { Entry, PublicMark, Publication } from '../models';
import type { FlagDto, PersonDto, RemovalDto, TombstoneDto } from './dto/views';
import { fullPublication } from './text';

/** The reason a person gave for a purge stays in the trail, because it may name somebody. */
const PURGE_REASON = 'DOME Registry removed this entry for good.';

const idOf = (value: unknown): Types.ObjectId | null =>
  value instanceof Types.ObjectId ? value : null;

/** The account that set a mark. Null when a row holds something else. */
export const markedBy = (mark: PublicMark | undefined): Types.ObjectId | null => idOf(mark?.by);

/** A mark as the public sees it. `role` is the one found in the trail when an old row has none. */
export function removalView(
  mark: PublicMark,
  names: Map<string, PersonDto>,
  role?: string,
): RemovalDto {
  const by = names.get(String(markedBy(mark)));
  return {
    at: mark.at,
    reason: typeof mark.reason === 'string' ? mark.reason : '',
    role: (typeof mark.role === 'string' && mark.role) || role || 'admin',
    ...(by ? { by } : {}),
  };
}

export function flagView(flag: Entry['flag'], names: Map<string, PersonDto>): FlagDto | undefined {
  if (!flag) return undefined;
  const kind = FLAG_KINDS.includes(flag.kind) ? flag.kind : 'other';
  return { kind, ...removalView(flag, names) };
}

export const tombstoneOf = (
  entry: Pick<Entry, 'shortid'>,
  publication: Partial<Publication> | undefined,
  removed: RemovalDto,
): TombstoneDto => ({
  id: entry.shortid,
  ...(publication ? { publication: fullPublication(publication) } : {}),
  removed,
});

export const purgedTombstone = (
  entry: Pick<Entry, 'shortid' | 'purgedAt' | 'tombstone' | 'updatedAt'>,
): TombstoneDto =>
  tombstoneOf(entry, entry.tombstone?.publication, {
    at: entry.purgedAt ?? entry.updatedAt,
    reason: PURGE_REASON,
    role: 'admin',
  });

const goneWith = (message: string, tombstone: TombstoneDto): GoneException =>
  new GoneException({ statusCode: 410, message, tombstone });

export const purged = (entry: Entry): GoneException =>
  goneWith('This entry was permanently removed.', purgedTombstone(entry));

export const removed = (tombstone: TombstoneDto): GoneException =>
  goneWith('This entry was removed.', tombstone);
