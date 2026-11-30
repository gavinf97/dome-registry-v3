import { Types } from 'mongoose';
import type { Publication } from '../models';
import { emptyContent } from '../scoring/fields';
import { changedPaths, compareFields } from './compare';
import { textFilter } from './entry-search';
import { toJsonLd } from './jsonld';
import type { EntryDetailDto } from './dto/views';
import { mergePublication } from './publication-input';
import { newShortId } from './short-id';
import { clean, cleanTags, escapeRegex, fullContent, fullPublication } from './text';

describe('text', () => {
  it('cleans text and tags', () => {
    expect(clean(' a\u0000\u0007b\tc\r\nd ')).toBe('ab\tc\nd');
    expect(cleanTags(['a ', 'a', '', 'b'])).toEqual(['a', 'b']);
  });

  it('escapes everything that has a meaning in a pattern', () => {
    const text = 'a.*+?^${}()|[]\\/-b';
    expect(new RegExp(`^${escapeRegex(text)}$`).test(text)).toBe(true);
    expect(new RegExp(`^${escapeRegex('.*')}$`).test('abc')).toBe(false);
  });

  it('fills in what an import left out', () => {
    expect(fullPublication(undefined)).toMatchObject({ title: '', tags: [] });
    const odd = { title: 3, tags: ['a', 1] } as unknown as Publication;
    expect(fullPublication(odd)).toMatchObject({ title: '', tags: ['a'] });
    expect(fullContent(undefined)).toEqual(emptyContent());
  });

  it('makes short ids of the cited form', () => {
    const ids = new Set(Array.from({ length: 200 }, newShortId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[0-9a-z]{10}$/);
  });
});

describe('textFilter', () => {
  it('escapes each word and limits their number', () => {
    expect(textFilter(undefined)).toEqual({});
    expect(textFilter('   ')).toEqual({});
    const filter = textFilter(`a.b ${'w '.repeat(20)}`) as { $and: { $or: object[] }[] };
    expect(filter.$and).toHaveLength(8);
    expect(filter.$and[0]?.$or[0]).toEqual({ shortid: { $regex: 'a\\.b', $options: 'i' } });
  });
});

describe('compare', () => {
  it('lists every field and marks the changed ones', () => {
    const before = { publication: { tags: ['a'] }, content: emptyContent() };
    const after = { publication: { tags: ['a', 'b'] }, content: emptyContent() };
    expect(compareFields(before, after)).toHaveLength(29);
    expect(changedPaths(before, after)).toEqual(['publication/tags']);
    expect(changedPaths(null, before)).toEqual(['publication/tags']);
  });
});

describe('mergePublication', () => {
  const current = fullPublication({ title: 'Old', journal: 'Set by the server' });
  it('changes named fields, never the journal, and stores identifiers in normal form', () => {
    const next = mergePublication(
      current,
      { doi: 'https://doi.org/10.1000/X', journal: 'Nature of examples' },
      () => ({ doi: '10.1000/x' }),
    );
    expect(next).toMatchObject({ title: 'Old', journal: 'Set by the server', doi: '10.1000/x' });
    expect(mergePublication(current, undefined, () => ({}))).toBe(current);
  });
});

describe('toJsonLd', () => {
  const detail = {
    id: 'abc',
    title: 'T',
    publication: { ...fullPublication({ title: 'T' }) },
    score: { total: 3, max: 21 },
    schemaVersion: '1.0.0',
    version: 1,
    status: 'published',
    publishedAt: new Date(0),
    updatedAt: new Date(0),
  } as EntryDetailDto;

  it('names DOME when the owner shows no ORCID, and leaves out empty values', () => {
    const doc = toJsonLd(
      { ...detail, owner: { id: String(new Types.ObjectId()), name: 'A registered user' } },
      'https://r.example.org',
    );
    expect(doc.creator).toMatchObject({ '@type': 'Organization' });
    expect(doc.citation).toEqual({ '@type': 'ScholarlyArticle', name: 'T' });
    expect(JSON.stringify(doc)).not.toContain('null');
  });
});
