import { Types } from 'mongoose';
import { canonicalJson, sha256, sign, verify } from '../common/signing';
import type { AuditEvent } from '../models';

const PURPOSE = 'audit-event';

/** An event before its place in the chain has been sealed. */
export type UnsealedEvent = Omit<AuditEvent, '_id' | 'hash'>;

/** Plain JSON values only, with empty objects removed, so a stored value reads back the same. */
export function plain(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (value instanceof Types.ObjectId) return value.toHexString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => plain(v) ?? null);
  if (typeof value !== 'object') return value;
  const entries = Object.entries(value)
    .map(([k, v]) => [k, plain(v)] as const)
    .filter(([, v]) => v !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/** Everything the hash covers. The database id is left out because it carries no meaning. */
function body(event: UnsealedEvent): string {
  return canonicalJson({
    stream: event.stream,
    seq: event.seq,
    at: event.at,
    actorId: event.actorId ? String(event.actorId) : null,
    actorRole: event.actorRole,
    viaToken: event.viaToken,
    action: event.action,
    revisionId: event.revisionId ? String(event.revisionId) : undefined,
    changedFields: event.changedFields,
    reason: event.reason,
    scoreBefore: event.scoreBefore,
    scoreAfter: event.scoreAfter,
    detail: plain(event.detail),
    isPublic: event.isPublic,
  });
}

/**
 * The hash is "<sha256>.<hmac>". The first part links the events. The second part needs the server
 * key, so a person who can edit the database cannot rebuild a chain that verifies.
 */
export function sealEvent(key: string, event: UnsealedEvent): string {
  const digest = sha256(event.previousHash + body(event));
  return `${digest}.${sign(key, PURPOSE, digest)}`;
}

function isSealed(key: string, event: AuditEvent): boolean {
  const [digest, mac] = event.hash.split('.');
  return digest === sha256(event.previousHash + body(event)) && verify(key, PURPOSE, digest, mac);
}

/** True when the events are complete from the first one, in order, and unchanged. */
export function isChainIntact(key: string, events: readonly AuditEvent[]): boolean {
  let previous = '';
  return events.every((event, i) => {
    const ok = event.seq === i + 1 && event.previousHash === previous && isSealed(key, event);
    previous = event.hash;
    return ok;
  });
}
