import type { Test } from 'supertest';
import type { EntryDetailDto, EntryPageDto, MyEntryPageDto, TrailDto } from './dto/views';
import { SchemaValidator } from '../schema-document/schema-validator';
import { buildOpenApi } from '../setup';
import { J1, J2 } from './testing/fakes';
import { ActorName, Harness, OTHER_DOI } from './testing/harness';

type Caller = ActorName | null;
const CALLERS: Caller[] = [
  'owner',
  'curator',
  'otherCurator',
  'admin',
  'stranger',
  'ownerToken',
  'suspended',
  null,
];

describe('Entry routes', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start();
    h.people.shown.set(h.actors.owner.accountId, {
      name: 'Sam Example',
      orcid: '0000-0000-0000-0001',
    });
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => h.stop());

  describe('permissions', () => {
    const draft = async () => h.draft();
    const submitted = async () => h.submitted();
    const published = async () => ({ id: await h.published(), rev: 1 });
    type Target = { id: string; rev: number };
    type Route = (as: ReturnType<Harness['as']>, t: Target) => Test;

    // The order of the results is the order of CALLERS.
    const table: [string, () => Promise<Target>, Route, number[]][] = [
      [
        'GET a draft',
        draft,
        (as, t) => as.get(`/entries/${t.id}`),
        [200, 404, 404, 200, 404, 200, 404, 404],
      ],
      [
        'GET a published entry',
        published,
        (as, t) => as.get(`/entries/${t.id}`),
        [200, 200, 200, 200, 200, 200, 200, 200],
      ],
      [
        'GET working',
        draft,
        (as, t) => as.get(`/entries/${t.id}/working`),
        [200, 404, 404, 200, 404, 200, 404, 401],
      ],
      [
        'GET working of a published entry',
        published,
        (as, t) => as.get(`/entries/${t.id}/working`),
        [200, 200, 404, 200, 404, 200, 404, 401],
      ],
      [
        'PATCH working',
        draft,
        (as, t) => as.patch(`/entries/${t.id}/working`, { rev: t.rev, changeNote: 'x' }),
        [200, 404, 404, 200, 404, 200, 404, 401],
      ],
      [
        'PATCH working of a published entry',
        published,
        (as, t) => as.patch(`/entries/${t.id}/working`, { rev: t.rev, changeNote: 'x' }),
        [200, 403, 404, 200, 404, 200, 404, 401],
      ],
      [
        'POST submit',
        draft,
        (as, t) => as.post(`/entries/${t.id}/submit`, { rev: t.rev }),
        [200, 404, 404, 200, 404, 403, 404, 401],
      ],
      [
        'POST unsubmit',
        submitted,
        (as, t) => as.post(`/entries/${t.id}/unsubmit`, { rev: t.rev }),
        [200, 403, 404, 200, 404, 403, 404, 401],
      ],
      [
        'DELETE working',
        draft,
        (as, t) => as.delete(`/entries/${t.id}/working`, { rev: t.rev }),
        [204, 404, 404, 204, 404, 403, 404, 401],
      ],
      [
        'POST removal-request',
        published,
        (as, t) => as.post(`/entries/${t.id}/removal-request`, { reason: 'Please' }),
        [200, 403, 404, 200, 404, 403, 404, 401],
      ],
      [
        'POST entries',
        () => Promise.resolve({ id: '', rev: 0 }),
        (as) => as.post('/entries', {}),
        [201, 201, 201, 201, 201, 201, 403, 401],
      ],
      [
        'GET my entries',
        () => Promise.resolve({ id: '', rev: 0 }),
        (as) => as.get('/my/entries'),
        [200, 200, 200, 200, 200, 200, 403, 401],
      ],
    ];
    const cases = table.flatMap(([name, make, route, codes]) =>
      CALLERS.map(
        (caller, i) => [name, caller ?? 'anonymous', make, route, caller, codes[i]!] as const,
      ),
    );

    it.each(cases)('%s as %s', async (_name, _label, make, route, caller, code) => {
      const target = await make();
      const res = await route(h.as(caller), target);
      expect(res.status).toBe(code);
      if (code >= 400) expect(JSON.stringify(res.body)).not.toContain('A model for examples');
    });

    it('answers every public route about an unpublished entry with 404', async () => {
      const { id } = await h.submitted();
      for (const path of [
        '',
        '/versions/1',
        '/compare?from=1&to=1',
        '/trail',
        '/observatory',
        '/schema.json',
        '/details.json',
        '/jsonld',
      ])
        for (const caller of [null, 'stranger', 'otherCurator'] as const)
          expect((await h.as(caller).get(`/entries/${id}${path}`)).status).toBe(404);
    });
  });

  it('describes every route with references that resolve', () => {
    const doc = buildOpenApi(h.app);
    const text = JSON.stringify(doc);
    for (const [, name] of text.matchAll(/#\/components\/schemas\/(\w+)/g))
      expect(Object.keys(doc.components?.schemas ?? {})).toContain(name);
    expect(Object.keys(doc.paths).sort()).toEqual([
      '/api/entries',
      '/api/entries/{id}',
      '/api/entries/{id}/compare',
      '/api/entries/{id}/details.json',
      '/api/entries/{id}/jsonld',
      '/api/entries/{id}/observatory',
      '/api/entries/{id}/removal-request',
      '/api/entries/{id}/schema.json',
      '/api/entries/{id}/submit',
      '/api/entries/{id}/trail',
      '/api/entries/{id}/unsubmit',
      '/api/entries/{id}/versions/{n}',
      '/api/entries/{id}/working',
      '/api/my/entries',
    ]);
  });

  describe('request bodies', () => {
    it.each([
      [{ ownerId: 'x' }],
      [{ journalId: J2.id }],
      [{ score: { total: 21 } }],
      [{ state: 'published' }],
      [{ isAiGenerated: false }],
      [{ publication: { journalId: J2.id } }],
      [{ publication: { title: { $ne: '' } } }],
      [{ publication: { year: 'soon' } }],
      [{ answers: [{ path: 'dataset/secret', value: 'x' }] }],
      [{ answers: [{ path: '__proto__/x', value: 'x' }] }],
      [{ answers: [{ path: 'dataset/splits', value: 'x', acceptedBy: 'me' }] }],
      [{ answers: [{ path: 'dataset/splits', value: 'x', quoteVerified: true }] }],
      [{ answers: [{ path: 'dataset/splits', value: 'x', source: 'curator' }] }],
      [{ answers: [{ path: 'dataset/splits', value: 'x', model: 'm' }] }],
      [{ answers: [{ path: 'dataset/splits', value: 'x'.repeat(20_001) }] }],
      [
        {
          answers: [
            { path: 'dataset/splits', value: 'a' },
            { path: 'dataset/splits', value: 'b' },
          ],
        },
      ],
      [{ rev: '1' }],
      [{ rev: undefined }],
    ])('are refused with 400: %j', async (body) => {
      const { id, rev } = await h.draft();
      const res = await h.as('owner').patch(`/entries/${id}/working`, { rev, ...body });
      expect(res.status).toBe(400);
    });

    it('needs a reason to ask for removal', async () => {
      const id = await h.published();
      const res = await h.as('owner').post(`/entries/${id}/removal-request`, { reason: '  ' });
      expect(res.status).toBe(400);
    });

    it('gives 409 with the current state on a stale save', async () => {
      const { id, rev } = await h.draft();
      const res = await h.as('owner').patch(`/entries/${id}/working`, { rev: rev - 1 });
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ current: { rev, updatedByName: 'Sam Example' } });
    });
  });

  describe('list', () => {
    let alpha: string;
    let beta: string;
    beforeAll(async () => {
      await h.entries.deleteMany({});
      alpha = await h.published();
      const { owner } = h.actors;
      const made = await h.writer.create(owner, {
        identifier: OTHER_DOI,
        publication: { title: 'a+b (beta) method', year: '2020' },
      });
      const saved = await h.writer.save(owner, made.id, {
        rev: made.rev,
        answers: [
          { path: 'dataset/provenance', value: 'PDB' },
          { path: 'dataset/splits', value: 'Random' },
        ],
      });
      const sent = await h.writer.submit(owner, made.id, { rev: saved.rev });
      await h.writer.publish(h.actors.otherCurator, made.id, { rev: sent.rev });
      beta = made.id;
      await h.submitted();
    });
    const list = async (query: string): Promise<EntryPageDto> => {
      const res = await h.as(null).get(`/entries${query}`);
      expect(res.status).toBe(200);
      return res.body as EntryPageDto;
    };
    const ids = async (query: string): Promise<string[]> =>
      (await list(query)).items.map((i) => i.id);

    it('holds published entries, with facets', async () => {
      const page = await list('');
      expect(page.total).toBe(2);
      expect(page.facets).toEqual({
        journals: expect.arrayContaining([
          { id: J1.id, name: J1.name, count: 1 },
          { id: J2.id, name: J2.name, count: 1 },
        ]) as unknown,
        years: [
          { year: '2024', count: 1 },
          { year: '2020', count: 1 },
        ],
        authorship: { ai: 0, human: 2 },
        yearRange: { from: '2020', to: '2024' },
      });
      expect(page.items.find((i) => i.id === alpha)).toMatchObject({
        title: 'A model for examples',
        journalRef: { id: J1.id, name: J1.name },
        score: { total: 1, max: 21, sections: { dataset: { done: 1, skip: 3 } } },
        isAiGenerated: false,
        authorship: 'human',
        version: 1,
      });
    });

    it('filters and sorts', async () => {
      expect(await ids('?sort=newest')).toEqual([beta, alpha]);
      expect(await ids('?sort=oldest')).toEqual([alpha, beta]);
      expect(await ids('?sort=score')).toEqual([beta, alpha]);
      expect(await ids('?sort=score_high')).toEqual([beta, alpha]);
      expect(await ids('?sort=score_low')).toEqual([alpha, beta]);
      expect(await ids('?sort=title')).toEqual([alpha, beta]);
      expect(await ids(`?journal=${J2.id}`)).toEqual([beta]);
      expect(await ids('?year=2024')).toEqual([alpha]);
      expect(await ids('?minScore=2')).toEqual([beta]);
      expect(await ids('?yearFrom=2021')).toEqual([alpha]);
      expect(await ids('?yearTo=2023')).toEqual([beta]);
      expect(await ids('?yearFrom=2020&yearTo=2024')).toHaveLength(2);
      expect(await ids('?yearFrom=2024&yearTo=2020')).toEqual([]);
      expect(await ids('?authorship=ai')).toEqual([]);
      expect(await ids('?authorship=human')).toHaveLength(2);
      expect(await ids('?limit=1&skip=1')).toEqual([alpha]);
    });

    it('counts each filter without itself and keeps the year range whole', async () => {
      const { facets, total } = await list('?yearFrom=2021&q=uniprot');
      expect(total).toBe(1);
      expect(facets.years).toEqual([{ year: '2024', count: 1 }]);
      expect((await list('?yearFrom=2021')).facets.years).toHaveLength(2);
      expect((await list('?authorship=ai')).facets.authorship).toEqual({
        ai: 0,
        human: 2,
      });
      expect(facets.yearRange).toEqual({ from: '2020', to: '2024' });
      expect((await list('?q=zzz')).facets.yearRange).toEqual({ from: '2020', to: '2024' });
    });

    it('never counts a year that is text or cannot be right', async () => {
      const { publishedRevisionId } = await h.entry(alpha);
      const setYear = (year: string) =>
        h.revisions.updateOne({ _id: publishedRevisionId }, { $set: { 'publication.year': year } });
      for (const year of ['Under review', '0024', '9999', '']) {
        await setYear(year);
        expect((await list('')).facets.yearRange).toEqual({ from: '2020', to: '2020' });
        expect(await ids('?yearFrom=2020&yearTo=2026')).toEqual([beta]);
      }
      await setYear('Under review');
      expect(await ids('?yearFrom=2020')).toEqual([beta]);
      await setYear('2024');
    });

    it('calls an entry human only when no tool drafted it and the record or the journal says so', async () => {
      const { _id, publishedRevisionId } = await h.entry(alpha);
      const shown = async () => {
        const item = (await list('')).items.find((i) => i.id === alpha);
        const { authorship } = (await h.as(null).get(`/entries/${alpha}`)).body as EntryDetailDto;
        expect(item?.authorship).toBe(authorship);
        for (const a of ['ai', 'human'])
          expect((await ids(`?authorship=${a}`)).includes(alpha)).toBe(a === authorship);
        return authorship;
      };
      const provenance = (key: string, source: string) =>
        h.revisions.updateOne(
          { _id: publishedRevisionId },
          { $set: { provenance: { [key]: { source } } } },
        );
      const original = (await h.revisions.findById(publishedRevisionId).lean())?.provenance;
      await provenance('dataset/splits#validationUsed', 'copilot');
      expect(await shown()).toBe('ai');
      await provenance('dataset/splits', 'agent_skill');
      expect(await shown()).toBe('ai');
      await provenance('dataset/splits', 'v1_import');
      const legacy = { v1Id: 'example', sourceHash: 'x' };
      for (const [mark, expected] of [
        [null, 'ai'],
        [true, 'ai'],
        [false, 'human'],
      ] as const) {
        await h.entries.updateOne({ _id }, { $set: { legacy, isAiGenerated: mark } });
        expect(await shown()).toBe(expected);
      }
      for (const [journalText, expected] of [
        ['*GigaByte ', 'human'],
        ['Other', 'ai'],
      ] as const) {
        const set = { legacy: { ...legacy, journalText }, isAiGenerated: null };
        await h.entries.updateOne({ _id }, { $set: set });
        expect(await shown()).toBe(expected);
        expect((await h.as(null).get(`/entries/${alpha}`)).body).toMatchObject({
          isAiGenerated: null,
          doiUrl: 'https://doi.org/10.1000/example.1',
        });
      }
      await h.entries.updateOne({ _id }, { $unset: { legacy: 1 } });
      await h.revisions.updateOne({ _id: publishedRevisionId }, { $set: { provenance: original } });
    });

    it('searches words in any field and escapes them', async () => {
      expect(await ids('?q=uniprot')).toEqual([alpha]);
      expect(await ids('?q=pdb%20METHOD')).toEqual([beta]);
      expect(await ids('?q=pdb%20uniprot')).toEqual([]);
      expect(await ids('?q=a%2Bb%20(beta)')).toEqual([beta]);
      expect(await ids('?q=.*')).toEqual([]);
      expect(await ids('?q=(')).toEqual([beta]);
      expect(await ids('?q=%20')).toHaveLength(2);
    });

    it('says when only the answers hold the words, and which spellings it added', async () => {
      const answers = await list('?q=uniprot');
      expect(answers.items[0]?.matchedIn).toBe('answers');
      expect(answers.search).toBeUndefined();
      const title = await list('?q=beta');
      expect(title.items[0]).not.toHaveProperty('matchedIn');
      expect((await list('?q=alphafold')).search?.also).toContain('AlphaFold2');
      expect((await list('')).items[0]).not.toHaveProperty('matchedIn');
    });

    it.each([
      'limit=101',
      'limit=0',
      'skip=-1',
      'sort=owner',
      'year=20',
      'authorship=unknown',
      'ai=true',
      'yearFrom=20',
      'yearTo[$ne]=x',
      'minScore=22',
      'q[$ne]=x',
      'journal[$ne]=x',
      `q=${'x'.repeat(301)}`,
      'other=1',
    ])('refuses ?%s', async (query) => {
      expect((await h.as(null).get(`/entries?${query}`)).status).toBe(400);
    });

    it('counts the sections of a revision stored without them', async () => {
      const { publishedRevisionId } = await h.entry(alpha);
      const score = { version: 1, total: 1, max: 21 };
      await h.revisions.updateOne({ _id: publishedRevisionId }, { $set: { score } });
      const page = await list('?q=uniprot');
      expect(page.items[0]?.score.sections.dataset).toEqual({ done: 1, skip: 3 });
    });

    it('leaves out removed, hidden and purged entries', async () => {
      const { admin } = h.actors;
      const total = async (): Promise<number> => (await list('')).total;
      await h.writer.remove(admin, alpha, { reason: 'x' });
      expect(await total()).toBe(1);
      await h.writer.restore(admin, alpha, { reason: 'x' });
      await h.writer.hideVersion(admin, alpha, { version: 1, reason: 'x' });
      expect(await total()).toBe(1);
      await h.writer.unhideVersion(admin, alpha, { version: 1, reason: 'x' });
      const other = await h.published();
      expect(await total()).toBe(3);
      await h.writer.purge(admin, other, { confirm: other, reason: 'x' });
      expect(await total()).toBe(2);
    });
  });

  describe('one entry', () => {
    let id: string;
    beforeAll(async () => {
      id = await h.published();
      await h.nextVersion(id, 'Five folds');
    });
    const get = async <T>(path: string, caller: Caller = null): Promise<T> => {
      const res = await h.as(caller).get(`/entries/${id}${path}`);
      expect(res.status).toBe(200);
      return res.body as T;
    };

    it('shows the current version, the owner by public name and the versions', async () => {
      const detail = await get<EntryDetailDto>('');
      expect(detail).toMatchObject({
        id,
        status: 'published',
        version: 2,
        owner: { name: 'Sam Example', orcid: '0000-0000-0000-0001' },
        importedFromV1: false,
        schemaVersion: '1.0.0',
        versions: [{ version: 2, changeNote: 'Five folds' }, { version: 1 }],
      });
      expect(Object.values(detail.can).every((v) => v === false)).toBe(true);
      expect((await get<EntryDetailDto>('', 'owner')).can['entry.edit']).toBe(true);
    });

    it('never returns stored fields', async () => {
      const text = JSON.stringify(await get(''));
      for (const key of ['_id', 'acceptedBy', 'normalised', 'legacy', 'createdBy', 'uuid'])
        expect(text).not.toContain(`"${key}"`);
    });

    it('shows and compares versions', async () => {
      expect(await get('/versions/1')).toMatchObject({ version: 1, score: { total: 1 } });
      const compared = await get<{ fields: { path: string; changed: boolean }[] }>(
        '/compare?from=1&to=2',
      );
      expect(compared).toMatchObject({ from: { version: 1 }, to: { version: 2 } });
      expect(compared.fields.filter((f) => f.changed)).toEqual([
        { path: 'dataset/splits', before: '', after: 'Five folds', changed: true },
      ]);
      expect(compared.fields).toHaveLength(29);
      for (const path of ['/versions/3', '/versions/0', '/compare?from=1&to=9'])
        expect((await h.as(null).get(`/entries/${id}${path}`)).status).toBe(404);
      for (const path of ['/versions/x', '/compare', '/compare?from=a&to=b'])
        expect((await h.as(null).get(`/entries/${id}${path}`)).status).toBe(400);
    });

    it('shows public events only, and says when the trail was changed', async () => {
      const trail = await get<TrailDto>('/trail');
      expect(trail.intact).toBe(true);
      expect(trail.events.map((e) => e.action)).toEqual(['created', 'published', 'published']);
      expect(trail.events[2]).toMatchObject({
        version: 2,
        role: 'curator',
        changedFields: ['dataset/splits'],
        scoreBefore: 1,
        scoreAfter: 2,
      });
      expect(trail.events[2]).not.toHaveProperty('detail');
      const { _id } = await h.entry(id);
      await h.events.updateOne({ stream: String(_id), action: 'saved' }, { $set: { reason: 'x' } });
      expect((await get<TrailDto>('/trail')).intact).toBe(false);
    });

    it('gives a valid schema document', async () => {
      const doc = await get<object>('/schema.json');
      expect(h.app.get(SchemaValidator, { strict: false }).problems(doc)).toEqual([]);
      expect(doc).toMatchObject({ shortid: id, public: true, score: 2, update: 1 });
      expect(JSON.stringify(doc)).not.toContain(h.actors.owner.accountId);
    });

    it('gives JSON-LD with no email address', async () => {
      const res = await h.as(null).get(`/entries/${id}/jsonld`).responseType('text');
      expect(res.headers['content-type']).toContain('application/ld+json');
      const body = (res.body as Buffer).toString();
      expect(body).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
      const doc = JSON.parse(body) as Record<string, unknown>;
      expect(doc).toMatchObject({
        '@type': 'Dataset',
        url: `https://registry.example.org/review/${id}`,
        version: '2',
        license: 'https://creativecommons.org/licenses/by/4.0/',
        creator: { '@type': 'Person', name: 'Sam Example' },
        citation: { '@type': 'ScholarlyArticle', name: 'A model for examples' },
      });
      for (const key of ['name', 'description', 'identifier', 'keywords'])
        expect(doc[key]).toBeTruthy();
      expect(String(doc.description).length).toBeGreaterThan(50);
    });

    it('hides a version from the public and not from reviewers', async () => {
      const { admin } = h.actors;
      await h.writer.hideVersion(admin, id, { version: 1, reason: 'Holds private data' });
      for (const path of ['/versions/1', '/compare?from=1&to=2']) {
        const res = await h.as(null).get(`/entries/${id}${path}`);
        expect(res.status).toBe(410);
        expect(res.body).toMatchObject({ hiddenReason: 'Holds private data' });
        expect((await h.as('otherCurator').get(`/entries/${id}${path}`)).status).toBe(410);
        expect((await h.as('curator').get(`/entries/${id}${path}`)).status).toBe(200);
        expect((await h.as('owner').get(`/entries/${id}${path}`)).status).toBe(200);
      }
      expect((await get<EntryDetailDto>('')).versions[1]).toMatchObject({ hidden: true });

      await h.writer.hideVersion(admin, id, { version: 2, reason: 'Also private' });
      for (const path of ['', '/schema.json', '/details.json', '/jsonld'])
        expect((await h.as(null).get(`/entries/${id}${path}`)).status).toBe(410);
      for (const version of [1, 2])
        await h.writer.unhideVersion(admin, id, { version, reason: 'Cleared' });
    });

    it('answers 410 with a tombstone once purged, on every route', async () => {
      await h.writer.purge(h.actors.admin, id, { confirm: id, reason: 'Legal request' });
      for (const path of [
        '',
        '/versions/1',
        '/compare?from=1&to=2',
        '/trail',
        '/schema.json',
        '/details.json',
        '/jsonld',
      ]) {
        const res = await h.as(null).get(`/entries/${id}${path}`);
        expect(res.status).toBe(410);
        expect(res.body).toMatchObject({
          tombstone: { id, publication: { title: 'A model for examples' } },
        });
        expect(JSON.stringify(res.body)).not.toContain('Legal request');
      }
      expect((await h.as('owner').get(`/entries/${id}/working`)).status).toBe(410);
    });

    it('answers 404 for an unknown id', async () => {
      for (const path of ['nothing', '$ne', 'x'.repeat(500)])
        expect((await h.as(null).get(`/entries/${path}`)).status).toBe(404);
    });
  });

  describe('duplicates', () => {
    it('names other entries for the paper only when the caller may know of them', async () => {
      await h.entries.deleteMany({});
      const { stranger, owner } = h.actors;
      const secret = await h.writer.create(stranger, {
        publication: { title: 'Secret', doi: '10.1000/dup' },
      });
      const mine = await h.writer.create(owner, {
        publication: { title: 'Mine', doi: '10.1000/DUP' },
      });
      expect(mine.duplicates).toEqual([]);
      const second = await h.writer.create(owner, { publication: { doi: '10.1000/dup' } });
      expect(second.duplicates).toEqual([{ id: mine.id, title: 'Mine', relation: 'own' }]);
      expect(JSON.stringify(second)).not.toContain(secret.id);

      const shown = await h.published();
      const other = await h.draft();
      await h.writer.hideVersion(h.actors.admin, shown, { version: 1, reason: 'Private' });
      const working = await h.as('owner').get(`/entries/${other.id}/working`);
      expect(JSON.stringify(working.body)).not.toContain(shown);
    });
  });

  describe('my entries', () => {
    it('lists own entries with their state', async () => {
      await h.entries.deleteMany({});
      const draft = await h.draft();
      const sent = await h.submitted();
      const shown = await h.published();
      const edited = await h.published();
      await h.writer.save(h.actors.owner, edited, { rev: 1, changeNote: 'x' });
      const removed = await h.published();
      await h.writer.remove(h.actors.admin, removed, { reason: 'x' });

      const page = (await h.as('owner').get('/my/entries')).body as MyEntryPageDto;
      expect(page.total).toBe(5);
      const states = Object.fromEntries(page.items.map((i) => [i.id, [i.status, i.rev]]));
      expect(states).toEqual({
        [draft.id]: ['draft', draft.rev],
        [sent.id]: ['submitted', sent.rev],
        [shown]: ['published', 1],
        [edited]: ['draft', 2],
        [removed]: ['removed', 1],
      });
      const only = (await h.as('owner').get('/my/entries?state=submitted')).body as MyEntryPageDto;
      expect(only.items.map((i) => i.id)).toEqual([sent.id]);
      const other = (await h.as('stranger').get('/my/entries')).body as MyEntryPageDto;
      expect(other.total).toBe(0);
    });
  });
});
