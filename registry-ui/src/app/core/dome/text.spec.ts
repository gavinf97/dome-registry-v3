import { EntryDetail } from '../api/types';
import { citation } from './cite';
import { actionLabel, detailLine, plural, sourceLabel, stateLabel } from './labels';
import { linkify } from './linkify';
import { wordDiff } from './word-diff';

const join = (parts: ReturnType<typeof wordDiff>, skip: 'added' | 'removed') =>
  parts.filter((p) => p.kind !== skip).map((p) => p.text).join('');

describe('wordDiff', () => {
  it('rebuilds both texts from its parts', () => {
    const before = 'Accuracy and MCC on the test set.\nFive folds.';
    const after = 'Accuracy, F1 and MCC on an external test set.\nFive folds.';
    const parts = wordDiff(before, after);
    expect(join(parts, 'added')).toBe(before);
    expect(join(parts, 'removed').replace(/\s+/g, ' ')).toBe(after.replace(/\s+/g, ' '));
    expect(parts.some((p) => p.kind === 'same' && p.text.includes('test set'))).toBe(true);
  });

  it('handles empty and equal texts', () => {
    expect(wordDiff('', '')).toEqual([]);
    expect(wordDiff('same', 'same')).toEqual([{ kind: 'same', text: 'same' }]);
    expect(wordDiff('', 'new')).toEqual([{ kind: 'added', text: 'new' }]);
    expect(wordDiff('old', '')).toEqual([{ kind: 'removed', text: 'old' }]);
  });

  it('shows very long texts as replaced, so the page does not freeze', () => {
    const long = (word: string) => Array.from({ length: 2000 }, (_, i) => word + i).join(' ');
    expect(wordDiff(long('a'), long('b')).map((p) => p.kind)).toEqual(['removed', 'added']);
  });
});

describe('linkify', () => {
  it('links addresses and leaves the sentence outside', () => {
    expect(linkify('See https://example.org/a_(b). Then (https://example.org/c).')).toEqual([
      { text: 'See ' },
      { text: 'https://example.org/a_(b)', href: 'https://example.org/a_(b)' },
      { text: '. Then (' },
      { text: 'https://example.org/c', href: 'https://example.org/c' },
      { text: ').' },
    ]);
  });

  it('never links anything but http and https', () => {
    expect(linkify('javascript:alert(1) data:text/html,x').every((p) => !p.href)).toBe(true);
  });
});

describe('citation', () => {
  const entry = {
    id: 'abc123',
    version: 2,
    title: 'A {method} for 50% of cases',
    year: '2024',
    publishedAt: '2026-01-05T00:00:00Z',
    publication: { title: 'A {method} for 50% of cases', doi: '10.5555/example.1' },
  } as unknown as EntryDetail;

  it('names the version a reader saw', () => {
    const { text, url } = citation(entry, 'https://registry.example.org');
    expect(url).toBe('https://registry.example.org/review/abc123/versions/2');
    expect(text).toContain('version 2 (2026)');
    expect(text).toContain('https://doi.org/10.5555/example.1');
  });

  it('keeps BibTeX valid', () => {
    const { bibtex } = citation(entry, 'https://registry.example.org');
    expect(bibtex).toContain('A method for 50\\% of cases');
  });
});

describe('labels', () => {
  it('say when a drafted answer has not been checked', () => {
    expect(sourceLabel({ source: 'copilot', accepted: false })).toContain('Not checked yet');
    expect(sourceLabel({ source: 'copilot', accepted: true, edited: true })).toContain('then edited');
    expect(sourceLabel({ source: 'manual', accepted: true })).toBe('Written by the author');
  });

  it('give every state a word and show unknown actions plainly', () => {
    expect(stateLabel('submitted').text).toBe('Awaiting review');
    expect(stateLabel('something').text).toBe('something');
    expect(actionLabel('published')).toBe('Approved and published');
    expect(actionLabel('changes-requested')).toBe('Asked for changes');
    expect(actionLabel('entry.newThing')).toBe('New thing');
    expect(detailLine({ revisionId: '0123456789abcdef01234567', state: 'added', list: [1] })).toBe('state: added');
    expect(plural(1, 'entry', 'entries')).toBe('1 entry');
    expect(plural(1200, 'entry', 'entries')).toBe('1,200 entries');
  });
});
