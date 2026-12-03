import { ClaimFacts, mayClaimAtOnce, relationTo } from './claims';

const ORCID = '0000-0002-1825-0097';
const free: ClaimFacts = { ownerId: null, locked: false, purged: false, authorOrcids: [] };

describe('claiming at once', () => {
  it('needs a verified iD that the first Registry recorded or the paper lists', () => {
    expect(mayClaimAtOnce(ORCID, { ...free, v1OwnerOrcid: ORCID })).toBe(true);
    expect(mayClaimAtOnce(ORCID, { ...free, authorOrcids: [ORCID] })).toBe(true);
    expect(mayClaimAtOnce(ORCID, free)).toBe(false);
    expect(mayClaimAtOnce(null, { ...free, authorOrcids: [ORCID] })).toBe(false);
  });

  it('never takes an owned, locked or purged entry', () => {
    const match = { ...free, authorOrcids: [ORCID] };
    expect(mayClaimAtOnce(ORCID, { ...match, ownerId: 'someone' })).toBe(false);
    expect(mayClaimAtOnce(ORCID, { ...match, locked: true })).toBe(false);
    expect(mayClaimAtOnce(ORCID, { ...match, purged: true })).toBe(false);
  });

  it('names what a person can do with another entry', () => {
    expect(relationTo('me', null, { ...free, ownerId: 'me' })).toBe('own');
    expect(relationTo('me', ORCID, { ...free, authorOrcids: [ORCID] })).toBe('claimable');
    expect(relationTo('me', ORCID, { ...free, ownerId: 'someone' })).toBe('other');
  });
});
