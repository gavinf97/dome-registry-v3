import { Action, Actor, can, EntryFacts } from './permissions';

const entry: EntryFacts = { ownerId: 'owner', journalId: 'J1', locked: false, sent: true };
const person = (over: Partial<Actor> = {}): Actor => ({
  accountId: 'someone',
  isAdmin: false,
  curatorOf: [],
  ...over,
});
const owner = person({ accountId: 'owner' });
const curator = person({ curatorOf: ['J1'] });
const otherCurator = person({ curatorOf: ['J2'] });
const admin = person({ isAdmin: true });
const stranger = person();

// action, owner, curator, other journal curator, admin, signed-in stranger
const TABLE: [Action, boolean, boolean, boolean, boolean, boolean][] = [
  ['entry.readUnpublished', true, true, false, true, false],
  ['entry.edit', true, false, false, true, false],
  ['entry.submit', true, false, false, true, false],
  ['entry.deleteDraft', true, false, false, true, false],
  ['entry.requestRemoval', true, false, false, true, false],
  ['entry.approve', false, true, false, true, false],
  ['entry.return', false, true, false, true, false],
  ['entry.reject', false, true, false, true, false],
  ['entry.correct', false, true, false, true, false],
  ['entry.flag', false, true, false, true, false],
  ['entry.remove', false, false, false, true, false],
  ['entry.note', false, true, false, true, false],
  ['version.hide', false, true, false, true, false],
  ['version.restore', false, true, false, true, false],
  ['entry.lock', false, false, false, true, false],
  ['entry.transfer', false, false, false, true, false],
  ['entry.setJournal', false, false, false, true, false],
  ['entry.assign', false, false, false, true, false],
  ['entry.purge', false, false, false, true, false],
  ['queue.read', false, true, true, true, false],
  ['journal.manage', false, false, false, true, false],
  ['grant.manage', false, false, false, true, false],
  ['account.manage', false, false, false, true, false],
  ['audit.read', false, false, false, true, false],
  ['claim.review', false, false, false, true, false],
];

describe('permission table', () => {
  it.each(TABLE)('%s', (action, o, c, oc, a, s) => {
    expect(
      [owner, curator, otherCurator, admin, stranger].map((x) => can(x, action, entry)),
    ).toEqual([o, c, oc, a, s]);
  });

  it.each(TABLE)('%s is refused to anonymous and suspended people', (action) => {
    expect(can(null, action, entry)).toBe(false);
    expect(can({ ...admin, suspended: true }, action, entry)).toBe(false);
  });

  it.each(['entry.approve', 'entry.reject', 'entry.correct', 'entry.flag'] as Action[])(
    'a curator cannot use %s on their own entry and an admin can',
    (action) => {
      expect(can(person({ accountId: 'owner', curatorOf: ['J1'] }), action, entry)).toBe(false);
      expect(can(person({ accountId: 'owner', isAdmin: true }), action, entry)).toBe(true);
    },
  );

  it('hides an entry from curators until it is first sent, and from nobody else', () => {
    const unsent = { ...entry, sent: false };
    for (const [action, byOwner, , , byAdmin] of TABLE) {
      if (action === 'queue.read') continue;
      expect(can(curator, action, unsent)).toBe(false);
      expect(can(owner, action, unsent)).toBe(byOwner);
      expect(can(admin, action, unsent)).toBe(byAdmin);
    }
  });

  it('gives no curator a right over an entry with no journal', () => {
    expect(can(curator, 'entry.approve', { ...entry, journalId: null })).toBe(false);
  });

  it('does not treat a missing owner as a match', () => {
    expect(can(person({ accountId: '' }), 'entry.edit', { ...entry, ownerId: null })).toBe(false);
  });

  it('stops edits on a locked entry and leaves reading open', () => {
    const locked = { ...entry, locked: true };
    expect(can(owner, 'entry.edit', locked)).toBe(false);
    expect(can(curator, 'entry.approve', locked)).toBe(false);
    expect(can(owner, 'entry.readUnpublished', locked)).toBe(true);
    expect(can(admin, 'entry.lock', locked)).toBe(true);
  });

  it('stops changes to a removed entry for everyone and leaves reading, flags and restoring', () => {
    const removed = { ...entry, removed: true };
    for (const action of [
      'entry.edit',
      'entry.submit',
      'entry.approve',
      'entry.correct',
      'version.restore',
    ] as Action[])
      for (const actor of [owner, curator, admin]) expect(can(actor, action, removed)).toBe(false);
    expect(can({ ...owner, viaToken: true }, 'entry.edit', removed)).toBe(false);
    expect(can(owner, 'entry.readUnpublished', removed)).toBe(true);
    expect(can(curator, 'entry.return', removed)).toBe(true);
    expect(can(admin, 'entry.remove', removed)).toBe(true);
    expect(can(curator, 'entry.remove', removed)).toBe(false);
  });

  it('limits an API token to its owner drafts', () => {
    const token = { ...owner, viaToken: true, isAdmin: true, curatorOf: ['J1'] };
    expect(can(token, 'entry.edit', entry)).toBe(true);
    expect(can(token, 'entry.submit', entry)).toBe(false);
    expect(can(token, 'grant.manage')).toBe(false);
    expect(can(token, 'entry.edit', { ...entry, ownerId: 'other' })).toBe(false);
    expect(can({ ...curator, viaToken: true }, 'entry.readUnpublished', entry)).toBe(false);
  });

  it('refuses everything on a purged entry', () => {
    expect(can(admin, 'entry.edit', { ...entry, purged: true })).toBe(false);
  });
});
