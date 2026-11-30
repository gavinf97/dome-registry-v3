import { Types } from 'mongoose';
import { Harness } from '../entries/testing/harness';
import type { Entry, Revision } from '../models';
import { emptyContent } from '../scoring/fields';
import { computeScore } from '../scoring/score';
import { LegacyModule } from './legacy.module';

const OWNER = new Types.ObjectId();
const QUERY = 'skip=0&limit=1000&text=%20&public=true&sort=publication.year&asc=true';

/** The keys the old list gave, from an archived download of the first Registry. */
const LIST_KEYS = [
  '_id',
  'created',
  'matches',
  'public',
  'publication',
  'score',
  'shortid',
  'updated',
  'uuid',
];
const PUBLICATION_KEYS = [
  'authors',
  'doi',
  'done',
  'journal',
  'pmid',
  'skip',
  'tags',
  'title',
  'year',
];

describe('Old routes', () => {
  let h: Harness;
  const seed = async (
    shortid: string,
    over: { entry?: Partial<Entry>; revision?: Partial<Revision>; year?: string; title?: string },
  ): Promise<void> => {
    const entryId = new Types.ObjectId();
    const content = emptyContent();
    content.dataset.provenance = `Data of ${shortid}`;
    content.model.output = 'classes';
    const revision = {
      _id: new Types.ObjectId(),
      entryId,
      state: 'published',
      versionNumber: 1,
      schemaVersion: '1.0.0',
      publication: {
        title: over.title ?? `Title of ${shortid}`,
        authors: 'Example A, Sample B',
        journal: 'Example Journal',
        year: over.year ?? '2023',
        doi: `10.1000/${shortid}`,
        pmid: `9${shortid.length}${shortid.charCodeAt(0)}`,
        pmcid: '',
        tags: ['protein folding'],
      },
      content,
      provenance: {},
      score: computeScore(content),
      createdBy: OWNER,
      createdAt: new Date('2024-01-01T00:00:00Z'),
      updatedAt: new Date('2024-01-01T00:00:00Z'),
      publishedAt: new Date('2024-01-02T00:00:00Z'),
      ...over.revision,
    };
    await h.revisions.create(revision);
    await h.entries.create({
      _id: entryId,
      shortid,
      uuid: `00000000-0000-4000-8000-${shortid.padStart(12, '0')}`,
      ownerId: OWNER,
      publishedRevisionId: revision._id,
      publishedVersions: revision.versionNumber ?? 1,
      createdAt: new Date('2024-01-01T00:00:00Z'),
      updatedAt: new Date('2024-01-01T00:00:00Z'),
      ...over.entry,
    });
  };
  const legacy = (n: number, over: Partial<NonNullable<Entry['legacy']>> = {}) => ({
    legacy: {
      v1Id: `63516fedb9c880af1f3050${n}0`,
      sourceHash: 'h',
      ownerOrcid: '0000-0000-0000-0009',
      journalText: 'Ex. J.',
      score: 17,
      listScore: 0.83,
      created: new Date('2022-10-20T15:57:33.212Z'),
      updated: new Date('2022-10-21T15:57:33.212Z'),
      ...over,
    },
  });

  beforeAll(async () => {
    h = await Harness.start([LegacyModule]);
    await seed('imported01', { entry: { ...legacy(1), isAiGenerated: null }, year: '2021' });
    await seed('revised001', {
      entry: { ...legacy(2), isAiGenerated: false },
      revision: { versionNumber: 2 },
      year: '2022',
    });
    await seed('aidrafted1', { entry: { isAiGenerated: true }, year: '2024' });
    await seed('newentry01', { entry: { isAiGenerated: false }, title: 'A (b) c*', year: '2020' });
    const when = { by: OWNER, at: new Date(), reason: 'x' };
    await seed('withdrawn1', { entry: { withdrawn: when } });
    await seed('hidden0001', { revision: { hidden: when } });
    await seed('purged0001', { entry: { purgedAt: new Date(), publishedRevisionId: null } });
    await seed('draft00001', { entry: { publishedRevisionId: null } });
  });
  afterAll(() => h.stop());

  const list = async (query: string): Promise<Record<string, unknown>[]> => {
    const res = await h.as(null).get(`/review?${query}`);
    expect(res.status).toBe(200);
    return res.body as Record<string, unknown>[];
  };
  const ids = async (query: string): Promise<unknown[]> =>
    (await list(query)).map((r) => r.shortid);

  it('gives the archive and EBI Search scripts every entry not marked as AI', async () => {
    const rows = await list(QUERY);
    expect(rows.map((r) => r.shortid)).toEqual(['newentry01', 'imported01', 'revised001']);
    const row = rows[1];
    expect(Object.keys(row!).sort()).toEqual(LIST_KEYS);
    expect(Object.keys(row!.publication as object).sort()).toEqual(PUBLICATION_KEYS);
    expect(row).toEqual({
      _id: '63516fedb9c880af1f305010',
      shortid: 'imported01',
      uuid: '00000000-0000-4000-8000-00imported01',
      created: '2022-10-20T15:57:33.212Z',
      updated: '2022-10-21T15:57:33.212Z',
      public: true,
      publication: {
        title: 'Title of imported01',
        authors: 'Example A, Sample B',
        journal: 'Example Journal',
        year: '2021',
        pmid: '910105',
        doi: '10.1000/imported01',
        done: 0,
        skip: 0,
        tags: ['protein folding'],
      },
      score: 0.83,
      matches: {
        'dataset/provenance': 'Data of imported01',
        'publication/title': 'Title of imported01',
        'publication/authors': 'Example A, Sample B',
        'publication/journal': 'Example Journal',
        'publication/tags': ['protein folding'],
      },
    });
  });

  it('follows the paging of the archive script', async () => {
    const page = (skip: number): Promise<unknown[]> =>
      ids(`skip=${skip}&limit=2&text=%20&public=true&sort=publication.year&asc=true`);
    expect(await page(0)).toEqual(['newentry01', 'imported01']);
    expect(await page(2)).toEqual(['revised001']);
    expect(await page(4)).toEqual([]);
  });

  it('keeps the inverted AI filter', async () => {
    expect(await ids(`${QUERY}&isAiGenerated=false`)).toEqual(['aidrafted1']);
    expect(await ids(`${QUERY}&isAiGenerated=true`)).not.toContain('aidrafted1');
    expect(await ids(`${QUERY}&isAiGenerated=true`)).toHaveLength(3);
  });

  it('gives the frozen ratio for an imported version and the new one otherwise', async () => {
    const scores = (await list(QUERY)).map((r) => [r.shortid, r.score]);
    expect(scores).toEqual([
      ['newentry01', 0.1],
      ['imported01', 0.83],
      ['revised001', 0.1],
    ]);
  });

  it('adds matches only when there is text, and the mark only when it is known', async () => {
    const rows = await list('');
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row).not.toHaveProperty('matches');
    expect(rows.find((r) => r.shortid === 'imported01')).not.toHaveProperty('isAiGenerated');
    expect(rows.find((r) => r.shortid === 'newentry01')).toHaveProperty('isAiGenerated', false);
  });

  it('searches escaped text, in one field when asked', async () => {
    expect(await ids('text=DATA%20OF%20IMPORTED')).toEqual(['imported01']);
    expect(await ids('text=(b)%20c*')).toEqual(['newentry01']);
    expect(await ids('text=.*')).toEqual([]);
    expect(await ids('text=Data%20of&filter=title')).toEqual([]);
    expect(await ids('text=folding&filter=tags')).toHaveLength(3);
    const [row] = await list('text=imported01&filter=title');
    expect(row?.matches).toEqual({ 'publication/title': 'Title of imported01' });
  });

  it('sorts as before', async () => {
    expect(await ids('sort=publication.year&asc=false')).toEqual([
      'revised001',
      'imported01',
      'newentry01',
    ]);
    expect((await ids('sort=score&asc=false'))[0]).toBe('imported01');
    expect((await ids('sort=publication.title'))[0]).toBe('newentry01');
    expect((await ids('sort=_id'))[0]).toBe('imported01');
  });

  it('gives no private entries, and ignores unknown parameters', async () => {
    expect(await ids('public=false')).toEqual([]);
    expect(await ids('limit=0')).toEqual([]);
    expect(await ids('other=1')).toHaveLength(3);
  });

  it.each([
    'limit=1001',
    'limit=x',
    'skip=-1',
    'sort=user',
    'filter=x',
    `text=${'x'.repeat(101)}`,
    'text=a&text=b',
  ])('refuses ?%s', async (query) =>
    expect((await h.as(null).get(`/review?${query}`)).status).toBe(400),
  );

  it('gives one entry with its sections and a score from 0 to 21', async () => {
    const res = await h.as(null).get('/review/imported01');
    expect(Object.keys(res.body as object).sort()).toEqual([
      '_id',
      'created',
      'dataset',
      'evaluation',
      'model',
      'optimization',
      'public',
      'publication',
      'score',
      'shortid',
      'updated',
      'uuid',
    ]);
    expect(res.body).toMatchObject({
      score: 17,
      dataset: { provenance: 'Data of imported01', splits: '', done: 1, skip: 3 },
    });
    expect((await h.as(null).get('/review/revised001')).body).toMatchObject({ score: 2 });
  });

  it('finds an entry by PMID, counts entries and lists the latest', async () => {
    expect((await h.as(null).get('/review/pmid/910105')).body).toMatchObject({
      shortid: 'imported01',
    });
    expect((await h.as(null).get('/review/pmid/1')).status).toBe(404);
    for (const path of ['total', 'totalpub'])
      expect((await h.as(null).get(`/review/${path}`)).text).toBe('4');
    const latest = (await h.as(null).get('/review/latest')).body as Record<string, unknown>[];
    expect(latest.map((r) => r.shortid)).toEqual([
      'aidrafted1',
      'revised001',
      'imported01',
      'newentry01',
    ]);
    expect(latest[2]).toEqual({
      _id: '63516fedb9c880af1f305010',
      title: 'Title of imported01',
      authors: 'Example A, Sample B',
      shortid: 'imported01',
      journal: 'Example Journal',
      year: '2021',
      created: '2022-10-20T15:57:33.212Z',
      score: 17,
    });
  });

  it('gives the old JSON-LD', async () => {
    const res = await h.as(null).get('/markup/imported01');
    expect(res.body).toMatchObject({
      '@type': 'Study',
      '@id': 'https://registry.dome-ml.org/review/imported01',
      citation: {
        '@type': 'ScholarlyArticle',
        '@id': '10.1000/imported01',
        name: 'Title of imported01',
      },
    });
  });

  it.each(['withdrawn1', 'hidden0001', 'purged0001', 'draft00001', 'unknown', '$ne'])(
    'gives 404 for %s to everyone, owner and admin included',
    async (id) => {
      for (const caller of [null, 'admin'] as const)
        for (const path of [`/review/${id}`, `/markup/${id}`])
          expect((await h.as(caller).get(path)).status).toBe(404);
    },
  );

  it('never returns an account id, an ORCID or an email address', async () => {
    for (const path of [
      `/review?${QUERY}`,
      '/review/imported01',
      '/review/latest',
      '/markup/imported01',
    ]) {
      const { text } = await h.as(null).get(path);
      expect(text).not.toContain(String(OWNER));
      expect(text).not.toContain('0000-0000-0000-0009');
      expect(text).not.toMatch(/[a-z0-9]@[a-z0-9-]+\.[a-z]/i);
      expect(text).not.toContain('"user"');
    }
  });

  it.each(['post', 'patch', 'delete'] as const)('refuses %s', async (method) => {
    expect((await h.as('admin')[method]('/review/imported01')).status).toBe(404);
  });
});
