import { Types } from 'mongoose';
import { sign } from '../common/signing';
import type { JournalGrant } from '../models';
import { GrantFacts, grantState, signGrant } from './grant-signing';

const KEY = 'k'.repeat(64);
const HOUR = 3_600_000;

function grant(over: Partial<GrantFacts> = {}): JournalGrant {
  const facts: GrantFacts = {
    _id: new Types.ObjectId(),
    accountId: new Types.ObjectId(),
    journalId: '101285081',
    grantedBy: new Types.ObjectId(),
    grantedAt: new Date(Date.now() - HOUR),
    ...over,
  };
  return { ...facts, signature: signGrant(KEY, facts) };
}

describe('the state of a grant', () => {
  it('accepts its own signature', () => {
    expect(grantState(KEY, grant())).toBe('live');
    expect(grantState(KEY, grant({ endsAt: new Date(Date.now() + HOUR) }))).toBe('live');
  });

  it('ends at the end date', () => {
    expect(grantState(KEY, grant({ endsAt: new Date(Date.now() - 1) }))).toBe('ended');
  });

  it.each([
    ['account', { accountId: new Types.ObjectId() }],
    ['journal', { journalId: '101215604' }],
    ['id', { _id: new Types.ObjectId() }],
    ['granter', { grantedBy: new Types.ObjectId() }],
    ['start', { grantedAt: new Date() }],
    ['end', { endsAt: new Date(Date.now() + 1000 * HOUR) }],
    ['no end', { endsAt: undefined }],
    ['signature', { signature: 'f'.repeat(64) }],
    ['signature type', { signature: { $ne: '' } }],
    ['missing signature', { signature: undefined }],
    ['journal type', { journalId: ['101285081'] }],
    ['account type', { accountId: 'abc' }],
    ['date type', { grantedAt: 'now' }],
    ['end type', { endsAt: 'never' }],
  ])('refuses a changed %s', (_, change) => {
    const row = grant({ endsAt: new Date(Date.now() + HOUR) });
    expect(grantState(KEY, { ...row, ...change } as unknown as JournalGrant)).toBe('invalid');
  });

  it('refuses a signature made with another key or for another purpose', () => {
    const row = grant();
    expect(grantState('x'.repeat(64), row)).toBe('invalid');
    expect(grantState(KEY, { ...row, signature: sign(KEY, 'session', row) })).toBe('invalid');
  });

  it('does not come back when revokedAt is cleared', () => {
    const facts = { ...grant(), revokedAt: new Date(), revokedBy: new Types.ObjectId() };
    const revoked = { ...facts, signature: signGrant(KEY, facts) };
    expect(grantState(KEY, revoked)).toBe('revoked');
    expect(grantState(KEY, { ...revoked, revokedAt: undefined })).toBe('invalid');
    const cleared = { ...revoked, revokedAt: undefined, revokedBy: undefined };
    expect(grantState(KEY, cleared)).toBe('invalid');
  });

  it('refuses a live row that only had revokedAt set by hand', () => {
    expect(grantState(KEY, { ...grant(), revokedAt: new Date() })).toBe('invalid');
  });
});
