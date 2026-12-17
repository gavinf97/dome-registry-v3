import { Types } from 'mongoose';
import type { ListEntriesDto } from './dto/inputs';
import { rankRows, searchRows, sortOf, toPublicRow } from './public-rows';
import type { LoadedRow, PublicEntryRow } from './public-rows';
import { spellingsOf } from './search-synonyms';
import { RANK, readSearch } from './search-terms';

let made = 0;
const row = (
  publication: LoadedRow['revision']['publication'],
  provenance = '',
  day = 1,
): PublicEntryRow => {
  const n = String(made++).padStart(10, '0');
  return toPublicRow({
    _id: new Types.ObjectId(),
    shortid: n,
    publishedVersions: 1,
    publishedRevisionId: new Types.ObjectId(),
    rev: 1,
    updatedAt: new Date(0),
    authorship: 'human',
    revision: {
      _id: new Types.ObjectId(),
      updatedAt: new Date(0),
      publishedAt: new Date(Date.UTC(2026, 0, day)),
      versionNumber: 1,
      publication,
      content: { dataset: { provenance } },
    } as unknown as LoadedRow['revision'],
  });
};

/** The rank of one entry for a search, or 0. */
const rank = (q: string, title: string, over: object = {}, answer = ''): number => {
  const one = row({ title, ...over }, answer);
  return rankRows([one], readSearch(q)!).get(one) ?? 0;
};

const ALPHAFOLD = row(
  {
    title: 'Highly accurate protein structure prediction with AlphaFold.',
    authors: 'Jumper J, Evans R, Senior AW, Hassabis D.',
    journal: 'Nature',
    year: '2021',
    doi: '10.1038/s41586-021-03819-2',
    pmid: '34265844',
    tags: ['Structural biology'],
  },
  'Protein Data Bank',
  1,
);
const MENTIONS = [2, 3, 4].map((day) =>
  row(
    { title: 'Classes of proteins from surface features', authors: 'Hu G' },
    'Structures predicted with AlphaFold 2 and a jumper. Protein structure prediction.',
    day,
  ),
);
const rows = [...MENTIONS, ALPHAFOLD];
const search = (q: string, over: Partial<ListEntriesDto> = {}) =>
  searchRows(rows, { q, skip: 0, limit: 20, ...over });

describe('a search for one paper', () => {
  it.each([
    'alphafold',
    'AlphaFold',
    'alpha fold',
    'alpha-fold',
    'alphafold2',
    'AF2',
    'jumper alphafold',
    'Jumper J',
    'J Jumper',
    'J. Jumper',
    'John Jumper',
    'AW Senior',
    'protein structure prediction',
    'Alphafold protein structure.',
    '"protein structure"',
    'structure-prediction',
    '10.1038/s41586-021-03819-2',
    'https://doi.org/10.1038/s41586-021-03819-2',
    'doi:10.1038/S41586-021-03819-2',
    '34265844',
    'PMID: 34265844',
    'highly accurate protein structure prediction with alphafold',
  ])('puts it first for %s', (q) => {
    expect(search(q).items[0]?.source.entry.shortid).toBe(ALPHAFOLD.source.entry.shortid);
  });

  it('finds nothing else by an identifier', () => {
    expect(search('10.1038/s41586-021-03819-2').total).toBe(1);
    expect(search(ALPHAFOLD.source.entry.shortid).total).toBe(1);
  });

  it('names the spellings it added', () => {
    expect(search('alphafold').also).toEqual(['AlphaFold2', 'AlphaFold3', 'AF2']);
    expect(search('protein').also).toEqual([]);
  });
});

describe('the rank of a match', () => {
  it('goes from the title to the answers', () => {
    expect(rank('random forest', 'Random forest.')).toBe(RANK.same);
    expect(rank('random forest', 'A random-forest model')).toBe(RANK.titlePhrase);
    expect(rank('random forest', 'Forest cover at random sites')).toBe(RANK.title);
    expect(rank('random forest', 'Trees', { tags: ['Random Forest'] })).toBe(RANK.publication);
    expect(rank('john jumper', 'Folds', { authors: 'Evans R, Jumper JM' })).toBe(
      RANK.possibleAuthor,
    );
    expect(rank('random forest', 'Trees', {}, 'We used random forests')).toBe(RANK.answerPhrase);
    expect(rank('random forest', 'Trees', {}, 'A random split of forest plots')).toBe(
      RANK.anywhere,
    );
    expect(rank('random forest', 'Trees')).toBe(0);
  });

  it('decides the order only when there are words and no other sort', () => {
    const sort = (over: Partial<ListEntriesDto>) => sortOf({ skip: 0, limit: 1, ...over });
    expect(sort({ q: 'x' })).toBe('relevance');
    expect(sort({ q: ' ' })).toBe('newest');
    expect(sort({ q: 'x', sort: 'oldest' })).toBe('oldest');
    const newest = search('alphafold', { sort: 'newest' }).items;
    expect(newest.at(-1)?.source.entry.shortid).toBe(ALPHAFOLD.source.entry.shortid);
  });

  it('does not depend on the filters', () => {
    // The words are in an entry of another journal, so a looser reading is not tried.
    expect(search('alphafold', { journal: 'other' }).total).toBe(0);
  });
});

describe('the words', () => {
  it.each([
    ['cat', 'Classification', 0],
    ['cat', 'A category', 0],
    ['cat', 'Images of cats', RANK.titlePhrase],
    ['rna', 'Alternative splicing', 0],
    ['rna', 'RNA-seq data', RANK.titlePhrase],
    ['predict', 'Prediction of folds', RANK.titlePhrase],
    ['forests', 'A forest model', RANK.titlePhrase],
    ['studies', 'A study of folds', RANK.titlePhrase],
    ['xray', 'An X-ray study', 0],
    ['x-ray', 'An Xray study', RANK.titlePhrase],
    ['covid-19', 'COVID 19 in children', RANK.titlePhrase],
    ['svm', 'A support vector machine for folds', RANK.title],
    ['support vector machine', 'An SVM for folds', RANK.title],
    ['neural network', 'Work by Ann', 0],
    ['prediction of the disorder', 'Disorder prediction', RANK.title],
    ['of ten', 'This is often so', 0],
    ['neuro*', 'Neurological signs', RANK.titlePhrase],
    ['kin*', 'Kinase sites', RANK.titlePhrase],
  ] as const)('%s in %s', (q, title, expected) => {
    // The second entry always matches, so the looser reading is not tried.
    const one = row({ title });
    expect(rankRows([one, row({ title: q })], readSearch(q)!).get(one) ?? 0).toBe(expected);
  });

  it('looks inside words only when nothing else is found', () => {
    const inside = row({ title: 'The tetrapeptide' });
    const whole = row({ title: 'A peptide' });
    const ids = (list: PublicEntryRow[], q: string) => [...rankRows(list, readSearch(q)!).keys()];
    expect(ids([inside, whole], 'peptide')).toEqual([whole]);
    expect(ids([inside], 'peptide')).toEqual([inside]);
  });

  it('reads marks as text', () => {
    expect(rank('a+b (beta)', 'Alpha (beta) a+b')).toBe(RANK.title);
    expect(rank('.*', 'Folds')).toBe(0);
    expect(rank('(', 'Folds (beta)')).toBeGreaterThan(0);
    expect(rank('(', 'Folds')).toBe(0);
    expect(rank('o\u2019neill', 'x', { authors: "O'Neill A" })).toBe(RANK.publication);
    expect(readSearch('  ')).toBeUndefined();
    expect(readSearch(undefined)).toBeUndefined();
  });

  it('stays quick on long and strange text', () => {
    const answer = 'aaaa-'.repeat(20_000);
    const started = performance.now();
    for (const q of ['a'.repeat(300), 'a-'.repeat(150), '( '.repeat(150), 'aaaa '.repeat(60)])
      rank(q, 'Folds', {}, answer);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('the spellings', () => {
  it('leave out what means something else in biology', () => {
    expect(spellingsOf('svm')).toContain('support vector machine');
    for (const term of ['gbm', 'MDS', 'rf', 'protein']) expect(spellingsOf(term)).toEqual([]);
  });
});
