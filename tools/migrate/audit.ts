import type { ObjectId } from 'mongodb';
import { canonicalJson, sha256, sign, verify } from '../../registry-ws/src/common/signing';

/**
 * The same seal as registry-ws/src/audit/chain.ts. It is written again here because that file needs
 * Mongoose. audit.test.ts holds a shared vector and compares both when that file is present.
 */
const PURPOSE = 'audit-event';

export interface ImportEvent {
  _id: ObjectId;
  stream: string;
  seq: number;
  at: Date;
  actorId: null;
  actorRole: 'system';
  action: 'imported';
  revisionId: ObjectId;
  changedFields: string[];
  reason: string;
  scoreAfter: number;
  detail: { source: string; sourceHash: string };
  isPublic: boolean;
  previousHash: string;
  hash: string;
}

type Sealed = { previousHash: string; hash: string } & Record<string, unknown>;

function plain(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => plain(v) ?? null);
  if (typeof value !== 'object') return value;
  if ('toHexString' in value) return String(value);
  const entries = Object.entries(value)
    .map(([k, v]) => [k, plain(v)] as const)
    .filter(([, v]) => v !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function digestOf(event: Record<string, unknown> & { previousHash: string }): string {
  const body = canonicalJson({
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
  return sha256(event.previousHash + body);
}

export function seal(key: string, event: object): string {
  const digest = digestOf(event as Sealed);
  return `${digest}.${sign(key, PURPOSE, digest)}`;
}

/** Without the key only the links are checked, which a person with database access could rebuild. */
export function chainIntact(key: string | undefined, events: readonly object[]): boolean {
  let previous = '';
  return (events as Sealed[]).every((event, i) => {
    const [digest, mac] = event.hash.split('.');
    const ok =
      event.seq === i + 1 &&
      event.previousHash === previous &&
      digest === digestOf(event) &&
      (key === undefined || verify(key, PURPOSE, digest, mac));
    previous = event.hash;
    return ok;
  });
}
