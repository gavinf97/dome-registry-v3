import { Harness } from '../entries/testing/harness';
import { StatsModule } from './stats.module';

describe('GET /stats', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start([StatsModule]);
  });
  afterAll(() => h.stop());

  it('counts public entries only and keeps the answer for five minutes', async () => {
    await h.published();
    await h.draft();
    const withdrawn = await h.published();
    await h.writer.withdraw(h.actors.admin, withdrawn, { reason: 'x' });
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

describe('GET /sitemap', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start([StatsModule]);
  });
  afterAll(() => h.stop());

  it('lists published entries and leaves out drafts and withdrawn ones', async () => {
    const shown = await h.published();
    const draft = await h.draft();
    const withdrawn = await h.published();
    await h.writer.withdraw(h.actors.admin, withdrawn, { reason: 'x' });
    const res = await h.as(null).get('/sitemap');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/xml');
    expect(res.text).toContain(`/review/${shown}</loc>`);
    expect(res.text).not.toContain(draft.id);
    expect(res.text).not.toContain(withdrawn);
  });
});
