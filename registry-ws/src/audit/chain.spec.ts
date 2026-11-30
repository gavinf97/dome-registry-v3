import { Types } from 'mongoose';
import type { AuditEvent } from '../models';
import { isChainIntact, plain, sealEvent, UnsealedEvent } from './chain';

const KEY = 'k'.repeat(64);

function chain(length: number, key = KEY): AuditEvent[] {
  const events: AuditEvent[] = [];
  for (let seq = 1; seq <= length; seq++) {
    const event: UnsealedEvent = {
      stream: 's',
      seq,
      at: new Date(1_700_000_000_000 + seq),
      actorId: new Types.ObjectId(),
      actorRole: 'owner',
      action: 'saved',
      changedFields: ['dataset/splits'],
      detail: { version: seq },
      isPublic: seq % 2 === 0,
      previousHash: events.at(-1)?.hash ?? '',
    };
    events.push({ _id: new Types.ObjectId(), ...event, hash: sealEvent(key, event) });
  }
  return events;
}

describe('audit chain', () => {
  it('accepts an untouched chain and an empty one', () => {
    expect(isChainIntact(KEY, chain(5))).toBe(true);
    expect(isChainIntact(KEY, [])).toBe(true);
  });

  const changes: [string, (e: AuditEvent) => void][] = [
    ['action', (e) => (e.action = 'published')],
    ['actor', (e) => (e.actorId = new Types.ObjectId())],
    ['no actor', (e) => (e.actorId = null)],
    ['role', (e) => (e.actorRole = 'admin')],
    ['time', (e) => (e.at = new Date(0))],
    ['reason', (e) => (e.reason = 'Added later')],
    ['fields', (e) => (e.changedFields = [])],
    ['detail', (e) => (e.detail = { version: 99 })],
    ['visibility', (e) => (e.isPublic = !e.isPublic)],
    ['token flag', (e) => (e.viaToken = true)],
    ['score', (e) => (e.scoreAfter = 21)],
    ['revision', (e) => (e.revisionId = new Types.ObjectId())],
    ['stream', (e) => (e.stream = 'other')],
    ['hash', (e) => (e.hash = 'not a hash')],
  ];
  it.each(changes)('finds a changed event: %s', (_, change) => {
    const events = chain(3);
    change(events[1]!);
    expect(isChainIntact(KEY, events)).toBe(false);
  });

  it('finds a removed event in the middle and at the start', () => {
    expect(isChainIntact(KEY, chain(4).toSpliced(1, 1))).toBe(false);
    expect(isChainIntact(KEY, chain(4).slice(1))).toBe(false);
  });

  it('finds events in the wrong order or twice', () => {
    const [a, b, c] = chain(3) as [AuditEvent, AuditEvent, AuditEvent];
    expect(isChainIntact(KEY, [a, c, b])).toBe(false);
    expect(isChainIntact(KEY, [a, b, b])).toBe(false);
  });

  it('refuses a whole chain rebuilt without the server key', () => {
    expect(isChainIntact(KEY, chain(3, 'x'.repeat(64)))).toBe(false);
  });

  it('cannot see a tail that was cut off', () => {
    expect(isChainIntact(KEY, chain(5).slice(0, 3))).toBe(true);
  });

  it('stores values that read back the same', () => {
    const id = new Types.ObjectId();
    expect(plain({ id, at: new Date(0), none: undefined, empty: {}, list: [1, null] })).toEqual({
      id: id.toHexString(),
      at: '1970-01-01T00:00:00.000Z',
      list: [1, null],
    });
    expect(plain({})).toBeUndefined();
  });
});
