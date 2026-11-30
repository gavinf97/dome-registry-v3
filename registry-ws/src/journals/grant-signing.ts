import { Types } from 'mongoose';
import { sign, verify } from '../common/signing';
import type { JournalGrant } from '../models';

const PURPOSE = 'journal-grant';

export type GrantState = 'live' | 'ended' | 'revoked' | 'invalid';
export type GrantFacts = Omit<JournalGrant, 'signature'>;

/**
 * What the signature covers. It includes the state, so a signature made for a live grant does not
 * fit a revoked one and the other way round. Revoking replaces the signature, so a person who only
 * clears `revokedAt` in the database is left with a row whose signature does not fit.
 */
function payload(grant: GrantFacts): Record<string, unknown> {
  return {
    _id: String(grant._id),
    accountId: String(grant.accountId),
    journalId: grant.journalId,
    grantedBy: String(grant.grantedBy),
    grantedAt: grant.grantedAt.toISOString(),
    endsAt: grant.endsAt?.toISOString() ?? null,
    state: grant.revokedAt ? 'revoked' : 'live',
    revokedAt: grant.revokedAt?.toISOString() ?? null,
    revokedBy: grant.revokedBy ? String(grant.revokedBy) : null,
  };
}

export const signGrant = (key: string, grant: GrantFacts): string =>
  sign(key, PURPOSE, payload(grant));

const isDate = (value: unknown): value is Date =>
  value instanceof Date && !Number.isNaN(value.getTime());
const isOptional = (value: unknown, test: (v: unknown) => boolean): boolean =>
  value === undefined || value === null || test(value);
const isId = (value: unknown): boolean => value instanceof Types.ObjectId;

/** The row comes from a database anyone on the network can write to. Every type is checked. */
function wellFormed(row: JournalGrant): boolean {
  return (
    isId(row._id) &&
    isId(row.accountId) &&
    isId(row.grantedBy) &&
    typeof row.journalId === 'string' &&
    isDate(row.grantedAt) &&
    isOptional(row.endsAt, isDate) &&
    isOptional(row.revokedAt, isDate) &&
    isOptional(row.revokedBy, isId)
  );
}

export function grantState(key: string, row: JournalGrant, now = Date.now()): GrantState {
  if (!wellFormed(row) || !verify(key, PURPOSE, payload(row), row.signature)) return 'invalid';
  if (row.revokedAt) return 'revoked';
  return row.endsAt && row.endsAt.getTime() <= now ? 'ended' : 'live';
}
