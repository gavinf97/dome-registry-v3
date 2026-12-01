import { GoneException } from '@nestjs/common';
import { Types } from 'mongoose';
import { FLAG_KINDS } from '../models';
import type { AuditEvent, Entry, PublicMark, Publication } from '../models';
import type { FlagDto, PersonDto, RemovalDto, TombstoneDto } from './dto/views';
import { fullPublication } from './text';

/** The reason a person gave for a purge stays in the trail, because it may name somebody. */
const PURGE_REASON = 'DOME Registry removed this entry for good.';

const idOf = (value: unknown): Types.ObjectId | null =>
  value instanceof Types.ObjectId ? value : null;

/** The account that set a mark. Null when a row holds something else. */
export const markedBy = (mark: PublicMark | undefined): Types.ObjectId | null => idOf(mark?.by);

/** Who set a mark, as the signed trail has it. */
export interface Voucher {
  by?: PersonDto;
  role: string;
}

/**
 * A mark as the public sees it. The row is not signed and anyone with the database could write one,
 * so a person and a role are named only when the trail vouches for them.
 */
export function removalView(mark: PublicMark, voucher?: Voucher): RemovalDto {
  return {
    at: mark.at instanceof Date && !Number.isNaN(mark.at.getTime()) ? mark.at : new Date(0),
    reason: reasonOf(mark),
    role: voucher?.role ?? '',
    ...(voucher?.by ? { by: voucher.by } : {}),
  };
}

const reasonOf = (mark: PublicMark): string => (typeof mark.reason === 'string' ? mark.reason : '');

/** The last of these events, when it is in a trail that verifies and says the same as the mark. */
export function voucherFor(
  mark: PublicMark,
  actions: readonly string[],
  undone: readonly string[],
  trail: { events: AuditEvent[]; intact: boolean },
  names: Map<string, PersonDto>,
): Voucher | undefined {
  if (!trail.intact) return undefined;
  const last = trail.events.findLast(
    (e) => actions.includes(e.action) || undone.includes(e.action),
  );
  if (!last || undone.includes(last.action) || (last.reason ?? '') !== reasonOf(mark))
    return undefined;
  if (String(last.actorId) !== String(markedBy(mark))) return undefined;
  const by = names.get(String(last.actorId));
  return { role: last.actorRole, ...(by ? { by } : {}) };
}

export function flagView(flag: Entry['flag'], voucher?: Voucher): FlagDto | undefined {
  if (!flag) return undefined;
  const kind = FLAG_KINDS.includes(flag.kind) ? flag.kind : 'other';
  return { kind, ...removalView(flag, voucher) };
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
