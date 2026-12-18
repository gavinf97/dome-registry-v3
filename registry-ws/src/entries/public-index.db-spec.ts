import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { ENTRY_MODEL } from '../models';
import { ENTRY_SORTS } from './dto/inputs';
import type { ListEntriesDto } from './dto/inputs';
import type { EntryPageDto } from './dto/views';
import { EntrySearch } from './entry-search';
import { CHECK_MS, PublicIndex, WAIT_MS } from './public-index';
import { searchRows } from './public-rows';
import { J1, J2 } from './testing/fakes';
import { Harness, OTHER_DOI } from './testing/harness';

describe('The public entries in memory', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(() => h.stop());

  const index = (): PublicIndex => h.app.get(PublicIndex);
  const list = async (query = ''): Promise<EntryPageDto> => {
    const res = await h.as(null).get(`/entries${query}`);
    expect(res.status).toBe(200);
    return res.body as EntryPageDto;
  };
  const ids = async (query = ''): Promise<string[]> => (await list(query)).items.map((i) => i.id);
  /** Proves that the lists do not read the database, by what it would say now. */
  const held = async (): Promise<string[] | null> =>
    (await index().current())?.map((r) => r.source.entry.shortid) ?? null;
  const later = async (ms: number, task: () => Promise<void>): Promise<void> => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + ms);
    try {
      await task();
    } finally {
      now.mockRestore();
    }
  };

  describe('against the database', () => {
    beforeAll(async () => {
      const made: string[] = [];
      for (let i = 0; i < 9; i++) {
        if (i % 3) made.push(await h.published());
        else {
          const { id, rev } = await h.submitted(OTHER_DOI);
          await h.writer.publish(h.actors.otherCurator, id, { rev });
          made.push(id);
        }
      }
      const shapes: [string, Record<string, unknown>][] = [
        ['2019', { 'publication.title': 'zeta ENZYME study', 'score.total': 9 }],
        ['2021', { 'publication.title': 'Alpha (beta) a+b', 'publication.tags': ['Kinase'] }],
        ['Under review', { 'provenance.dataset/splits#x': { source: 'copilot' } }],
        ['0031', { 'content.model.output': 'Élan Vital .* value' }],
        ['2024', { 'publication.authors': 'O’Neill A', 'content.dataset.splits': 7 }],
        ['', { 'publication.title': '' }],
      ];
      for (const [i, [year, set]] of shapes.entries()) {
        const { publishedRevisionId, _id } = await h.entry(made[i]!);
        await h.revisions.collection.updateOne(
          { _id: publishedRevisionId! },
          { $set: { 'publication.year': year, ...set } },
        );
        if (i < 3)
          await h.entries.collection.updateOne(
            { _id },
            {
              $set: {
                legacy: { v1Id: String(i), sourceHash: 'x' },
                isAiGenerated: [true, false, null][i],
              },
            },
          );
      }
      const bare = await h.entry(made[6]!);
      await h.revisions.collection.updateOne(
        { _id: bare.publishedRevisionId! },
        { $set: { score: { version: 1, total: 1, max: 21 } }, $unset: { publishedAt: 1 } },
      );
      // No date and no score at all, and names that MongoDB could fail to trim.
      const odd = await h.entry(made[7]!);
      await h.revisions.collection.updateOne(
        { _id: odd.publishedRevisionId! },
        {
          $set: {
            'publication.journal': { a: 1 },
            'publication.doi': '[x](https://doi.org/10.1000/x)',
          },
          $unset: { score: 1, publishedAt: 1 },
        },
      );
      const unmarked = (journalText: unknown) => ({
        $set: {
          legacy: { v1Id: String(journalText), sourceHash: 'x', journalText },
          isAiGenerated: null,
        },
      });
      await h.entries.collection.updateOne({ _id: odd._id }, unmarked(7));
      const byHand = await h.entry(made[8]!);
      await h.entries.collection.updateOne({ _id: byHand._id }, unmarked(' *GigaScience* '));
      await index().start();
    });

    const queries: Partial<ListEntriesDto>[] = [];
    const words = [
      '',
      'uniprot',
      'ENZYME',
      'a+b (beta)',
      '.*',
      'kinase',
      'élan',
      'zzz',
      'a b c',
      '2021',
      '(',
      'o’neill',
      'enzyme study',
      'enzyme-studies',
      '"zeta enzyme"',
      'zeta enzyme study',
      'kin*',
      'zyme',
      'A O’Neill',
      'Andrew O’Neill',
      'neural network',
      'the',
      OTHER_DOI,
      `https://doi.org/${OTHER_DOI}`,
    ];
    for (const q of words)
      for (const over of [
        {},
        { sort: 'newest' },
        { sort: 'score_low' },
        { sort: 'title' },
        { authorship: 'ai' },
        { authorship: 'human', sort: 'title' },
      ] as Partial<ListEntriesDto>[])
        queries.push({ q, ...over });
    for (const sort of ENTRY_SORTS)
      queries.push(
        { sort, skip: 2, limit: 3 },
        { sort, yearFrom: '2019', yearTo: '2022' },
        { sort, yearFrom: '2020' },
        { sort, yearTo: '2021', authorship: 'ai' },
        { sort, year: '2024' },
        { sort, yearFrom: '2024', yearTo: '2019' },
        { sort, minScore: 2 },
        { sort, journal: J1.id },
        { sort, journal: J2.id, q: 'uniprot', authorship: 'human', yearFrom: '2000' },
        { sort, skip: 500 },
      );

    it.each(queries.map((q) => [JSON.stringify(q), q] as const))(
      'agrees on %s',
      async (_, over) => {
        const query: ListEntriesDto = { skip: 0, limit: 20, ...over };
        const rows = await index().current();
        expect(rows).toHaveLength(9);
        const plain = (found: Awaited<ReturnType<EntrySearch['fromDatabase']>>) => ({
          ...found,
          items: found.items.map(({ source, journalId, rank }) => ({
            journalId,
            rank,
            id: source.entry.shortid,
            ai: source.entry.isAiGenerated,
            versions: source.entry.publishedVersions,
            authorship: source.authorship,
            score: source.score,
            title: source.revision.publication?.title,
            authors: source.revision.publication?.authors,
            year: source.revision.publication?.year,
            doi: source.revision.publication?.doi,
            version: source.revision.versionNumber,
            publishedAt: source.revision.publishedAt,
            updatedAt: source.revision.updatedAt,
          })),
        });
        expect(plain(searchRows(rows!, query))).toEqual(
          plain(await h.app.get(EntrySearch).fromDatabase(query)),
        );
      },
    );
  });

  describe('after a change here', () => {
    const { admin } = { admin: 'admin' as const };
    it('shows it in the next list', async () => {
      const actor = h.actors[admin];
      const id = await h.published();
      expect(await held()).toContain(id);
      expect(await ids()).toContain(id);

      await h.writer.remove(actor, id, { reason: 'x' });
      expect(await held()).not.toContain(id);
      expect(await ids()).not.toContain(id);
      await h.writer.restore(actor, id, { reason: 'x' });
      expect(await ids()).toContain(id);

      await h.writer.hideVersion(actor, id, { version: 1, reason: 'x' });
      expect(await held()).not.toContain(id);
      await h.writer.unhideVersion(actor, id, { version: 1, reason: 'x' });
      expect(await held()).toContain(id);

      await h.nextVersion(id, 'Split by cluster quetzal');
      expect(await ids('?q=quetzal')).toEqual([id]);
      expect((await list('?q=quetzal')).items[0]).toMatchObject({
        version: 2,
        score: { total: 2 },
      });

      await h.writer.setJournal(actor, id, { journalId: J2.id, reason: 'x' });
      expect((await list('?q=quetzal')).items[0]?.journalRef?.id).toBe(J2.id);

      await h.writer.purge(actor, id, { confirm: id, reason: 'x' });
      expect(await held()).not.toContain(id);
      expect(await ids('?q=quetzal')).toEqual([]);
    });

    it('keeps drafts out', async () => {
      const { id } = await h.submitted();
      expect(await held()).not.toContain(id);
    });

    it('uses the database when a changed entry cannot be read again', async () => {
      const id = await h.published();
      const model = h.app.get<typeof h.entries>(getModelToken(ENTRY_MODEL));
      const real = model.aggregate.bind(model);
      const spy = jest.spyOn(model, 'aggregate').mockImplementation(((stages: never, o: never) => {
        const text = JSON.stringify(stages);
        if (text.includes('"$in":["')) throw new Error('away');
        return real(stages, o);
      }) as never);
      await h.writer.remove(h.actors.admin, id, { reason: 'x' });
      spy.mockRestore();
      expect(await held()).toBeNull();
      expect(await ids()).not.toContain(id);
      await later(20_000, async () => {
        expect(await held()).toBeNull();
        await index().loaded();
      });
      expect(await held()).not.toContain(id);
    });

    it('never loses a change made while it loads', async () => {
      const id = await h.published();
      const started = index().start();
      await h.writer.remove(h.actors.admin, id, { reason: 'x' });
      await started;
      expect(await held()).not.toContain(id);
      const again = index().start();
      await h.writer.restore(h.actors.admin, id, { reason: 'x' });
      await again;
      expect(await held()).toContain(id);
    });
  });

  describe('after a change made elsewhere', () => {
    const outside = (id: Types.ObjectId, update: object): Promise<unknown> =>
      h.app
        .get<typeof h.entries>(getModelToken(ENTRY_MODEL))
        .collection.updateOne({ _id: id }, update);
    const withdrawn = { by: new Types.ObjectId(), at: new Date(), reason: 'x' };

    it('finds it with a check', async () => {
      const id = await h.published();
      const { _id } = await h.entry(id);
      await outside(_id, { $set: { withdrawn } });
      expect(await held()).toContain(id);
      await index().check();
      expect(await held()).not.toContain(id);
      await outside(_id, { $unset: { withdrawn: 1 }, $set: { journalId: J2.id } });
      await index().check();
      expect((await index().current())?.find((r) => r.id === String(_id))?.journalId).toBe(J2.id);
    });

    it('checks by itself, and waits for the check after a quiet time', async () => {
      const id = await h.published();
      const { publishedRevisionId } = await h.entry(id);
      await h.revisions.collection.updateOne(
        { _id: publishedRevisionId! },
        { $set: { hidden: withdrawn } },
      );
      expect(await held()).toContain(id);
      await later(WAIT_MS + 1000, async () => {
        expect(await held()).not.toContain(id);
      });
      expect(CHECK_MS).toBeLessThan(WAIT_MS);
    });
  });

  it('is off until it is started', async () => {
    const other = await Harness.start();
    try {
      expect(await other.app.get(PublicIndex).current()).toBeNull();
    } finally {
      await other.stop();
    }
  });
});
