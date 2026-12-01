import { PublicIndex } from '../entries/public-index';
import { J1, J2 } from '../entries/testing/fakes';
import { Harness } from '../entries/testing/harness';
import { StatsModule } from './stats.module';
import { StatsService } from './stats.service';

describe('GET /stats', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start([StatsModule]);
  });
  afterAll(() => h.stop());

  it('counts public entries only and keeps the answer for five minutes', async () => {
    await h.published();
    await h.draft();
    const removed = await h.published();
    await h.writer.remove(h.actors.admin, removed, { reason: 'x' });
    const first = await h.as(null).get('/stats');
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      entries: 1,
      journals: 1,
      byYear: [{ year: '2024', count: 1 }],
    });
    await h.published();
    expect((await h.as(null).get('/stats')).body).toEqual(first.body);
  });

  it('answers with the old figures while it counts again', async () => {
    const old = (await h.as(null).get('/stats')).body as { entries: number };
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000);
    try {
      expect((await h.as(null).get('/stats')).body).toEqual(old);
    } finally {
      now.mockRestore();
    }
    for (let i = 0; i < 50; i++) {
      const { body } = (await h.as(null).get('/stats')) as { body: { entries: number } };
      if (body.entries === old.entries + 1) return;
      await new Promise((done) => setTimeout(done, 20));
    }
    throw new Error('The figures were not counted again');
  });
});

describe('GET /journals/:id/stats', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start([StatsModule]);
  });
  afterAll(() => h.stop());

  it('counts the released entries of one journal, the same from memory and from the database', async () => {
    const ai = await h.published();
    const { _id, publishedRevisionId } = await h.entry(ai);
    await h.entries.collection.updateOne(
      { _id },
      { $set: { legacy: { v1Id: '1', sourceHash: 'x', journalText: 7 }, isAiGenerated: null } },
    );
    await h.revisions.collection.updateOne(
      { _id: publishedRevisionId! },
      { $set: { 'publication.journal': 7 } },
    );
    await h.published();
    const removed = await h.published();
    await h.writer.remove(h.actors.admin, removed, { reason: 'x' });
    const service = h.app.get(StatsService);
    const fromDatabase = (await service.journal(J1.id))!;
    expect(fromDatabase).toMatchObject({
      entries: 2,
      meanScore: 1,
      authorship: { ai: 1, human: 1 },
      byYear: [{ year: '2024', ai: 1, human: 1 }],
    });
    await h.app.get(PublicIndex).start();
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000);
    const fromMemory = (await service.journal(J1.id))!;
    now.mockRestore();
    expect({ ...fromMemory, generated: 0 }).toEqual({ ...fromDatabase, generated: 0 });
    const reply = await h.as(null).get(`/journals/${J1.id}/stats`);
    expect(reply.body).toEqual(JSON.parse(JSON.stringify(fromMemory)));
  });

  it('answers for a journal with no entries, and 404 for no such journal', async () => {
    const empty = await h.as(null).get(`/journals/${J2.id}/stats`);
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({ entries: 0, meanScore: 0, authorship: { ai: 0, human: 0 } });
    for (const id of ['nothing', '%24ne', 'x'.repeat(100)])
      expect((await h.as(null).get(`/journals/${id}/stats`)).status).toBe(404);
  });
});

describe('GET /sitemap', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start([StatsModule]);
  });
  afterAll(() => h.stop());

  it('lists published entries and leaves out drafts and removed ones', async () => {
    const shown = await h.published();
    const draft = await h.draft();
    const removed = await h.published();
    await h.writer.remove(h.actors.admin, removed, { reason: 'x' });
    const res = await h.as(null).get('/sitemap');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/xml');
    expect(res.text).toContain(`/review/${shown}</loc>`);
    expect(res.text).not.toContain(draft.id);
    expect(res.text).not.toContain(removed);
  });
});
