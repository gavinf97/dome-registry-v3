import { emptyContent } from '../scoring/fields';
import { diffRevisions } from './diff';
import { factsOf, refusal, reviewedJournals, scopeFilter } from './scope';
import type { EntryHead } from './scope';

const publication = {
  title: 'A',
  authors: 'B',
  journal: 'J',
  year: '2024',
  doi: '',
  pmid: '',
  pmcid: '',
  tags: ['x', 'y'],
};

describe('diffRevisions', () => {
  it('lists every field and marks what changed', () => {
    const before = { publication, content: emptyContent() };
    const after = { publication: { ...publication, tags: ['x'] }, content: emptyContent() };
    after.content.dataset.provenance = 'UniProt';
    const diff = diffRevisions(before, after);
    expect(diff).toHaveLength(8 + 21);
    expect(diff.filter((row) => row.changed)).toEqual([
      { path: 'publication/tags', before: 'x, y', after: 'x', changed: true },
      { path: 'dataset/provenance', before: '', after: 'UniProt', changed: true },
    ]);
  });

  it('shows everything as new when nothing is published', () => {
    const diff = diffRevisions(undefined, { publication, content: emptyContent() });
    expect(diff.find((row) => row.path === 'publication/title')).toMatchObject({
      before: '',
      after: 'A',
      changed: true,
    });
  });

  it('lists details filled on either side, as text', () => {
    const content = emptyContent();
    const before = {
      publication,
      content,
      details: { 'model/availability': { licences: ['MIT'] } },
    };
    const after = {
      publication,
      content,
      details: { 'model/availability': { licences: ['MIT'], sourceReleased: 'not_reported' } },
    };
    expect(diffRevisions(before, after).slice(8 + 21)).toEqual([
      {
        path: 'model/availability#sourceReleased',
        before: '',
        after: 'Not reported',
        changed: true,
      },
      { path: 'model/availability#licences', before: 'MIT', after: 'MIT', changed: false },
    ]);
  });

  it('survives stored values that are not text', () => {
    const odd = {
      publication: null,
      content: { dataset: 'x', model: { output: { a: 1 } } },
      details: 'x',
    };
    expect(diffRevisions(odd as never, odd as never).every((row) => !row.changed)).toBe(true);
  });
});

describe('review scope', () => {
  const admin = { accountId: 'a', isAdmin: true, curatorOf: [] };
  const curator = { accountId: 'c', isAdmin: false, curatorOf: ['j1', 'j2'] };

  it('gives admins everything, curators their journals and everyone else nothing', () => {
    expect(reviewedJournals(admin)).toBeNull();
    const sent = { $or: [{ sentAt: { $exists: true } }, { publishedRevisionId: { $ne: null } }] };
    expect(scopeFilter(curator)).toEqual({ journalId: { $in: ['j1', 'j2'] }, ...sent });
    for (const actor of [
      { ...curator, curatorOf: [] },
      { ...curator, suspended: true },
      { ...admin, suspended: true },
      { ...admin, viaToken: true },
      { ...curator, viaToken: true },
    ])
      expect(scopeFilter(actor)).toEqual({ journalId: { $in: [] }, ...sent });
  });

  it('says why a reviewer was refused', () => {
    const entry = {
      ownerId: 'c',
      journalId: 'j1',
      locked: false,
      sentAt: new Date(),
    } as unknown as EntryHead;
    expect(factsOf(entry).ownerId).toBe('c');
    expect(refusal(curator, 'entry.approve', entry)).toContain('You wrote it');
    expect(refusal(curator, 'entry.approve', { ...entry, ownerId: null, locked: true })).toContain(
      'locked',
    );
  });
});
