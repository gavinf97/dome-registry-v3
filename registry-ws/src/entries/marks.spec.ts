import { Types } from 'mongoose';
import type { AuditEvent, PublicMark } from '../models';
import { flagView, removalView, voucherFor } from './marks';

const by = new Types.ObjectId();
const names = new Map([[String(by), { id: 'p1', name: 'Mara Lindqvist' }]]);
const at = new Date('2026-12-01T10:00:00Z');
const mark: PublicMark = { by, at, reason: 'The paper was retracted.', role: 'admin' };
const event = (over: Partial<AuditEvent> = {}): AuditEvent =>
  ({
    action: 'flagged',
    actorId: by,
    actorRole: 'curator',
    reason: mark.reason,
    ...over,
  }) as AuditEvent;
const vouch = (events: AuditEvent[], intact = true) =>
  voucherFor(mark, ['flagged'], ['unflagged'], { events, intact }, names);

describe('who set a notice', () => {
  it('comes from the trail and never from the row', () => {
    expect(vouch([event()])).toEqual({ role: 'curator', by: { id: 'p1', name: 'Mara Lindqvist' } });
    expect(flagView({ ...mark, kind: 'retracted' })).toEqual({
      kind: 'retracted',
      at,
      reason: mark.reason,
      role: '',
    });
  });

  it.each([
    ['no event', []],
    ['another reason', [event({ reason: 'Something else.' })]],
    ['another person', [event({ actorId: new Types.ObjectId() })]],
    ['a notice that was taken away', [event(), event({ action: 'unflagged' })]],
  ])('names nobody with %s', (_name, events) => {
    expect(vouch(events)).toBeUndefined();
  });

  it('names nobody when the trail does not verify', () => {
    expect(vouch([event()], false)).toBeUndefined();
  });

  it('survives a row that holds no date', () => {
    const view = removalView({ ...mark, at: 'soon' as unknown as Date });
    expect(() => view.at.toISOString()).not.toThrow();
  });
});
