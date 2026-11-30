import { AuditLog } from '../seams';
import { Harness } from './testing/harness';

/** Each test stops the write path between two writes, as a crash would. */
describe('A crash between writes', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => h.stop());

  const crash = (): void => {
    jest.spyOn(h.store, 'casEntry').mockRejectedValueOnce(new Error('crash'));
  };
  const versions = async (id: string): Promise<number[]> => {
    const res = await h.as(null).get(`/entries/${id}`);
    return (res.body as { versions: { version: number }[] }).versions.map((v) => v.version);
  };

  it('before the pointer moves leaves the first publication to be tried again', async () => {
    const { id, rev } = await h.submitted();
    crash();
    await expect(h.writer.publish(h.actors.curator, id, { rev })).rejects.toThrow('crash');
    expect((await h.as(null).get(`/entries/${id}`)).status).toBe(404);
    expect((await h.as('owner').get(`/entries/${id}/working`)).body).toMatchObject({
      state: 'submitted',
      rev,
    });
    await h.writer.publish(h.actors.curator, id, { rev });
    expect(await versions(id)).toEqual([1]);
  });

  it('leaves the public version as it was, and the number is used again', async () => {
    const id = await h.published();
    const { owner, curator } = h.actors;
    const open = await h.writer.save(owner, id, {
      rev: 1,
      answers: [{ path: 'dataset/splits', value: 'Five folds' }],
    });
    const sent = await h.writer.submit(owner, id, { rev: open.rev, changeNote: 'Splits' });
    for (let i = 0; i < 2; i++) {
      crash();
      await expect(h.writer.publish(curator, id, { rev: sent.rev })).rejects.toThrow('crash');
      expect(await versions(id)).toEqual([1]);
      expect((await h.as(null).get(`/entries/${id}/versions/2`)).status).toBe(404);
      expect((await h.as(null).get(`/entries/${id}`)).body).toMatchObject({
        version: 1,
        score: { total: 1 },
      });
      const list = await h.as(null).get(`/entries?q=${id}`);
      expect(list.body).toMatchObject({ total: 1, items: [{ version: 1 }] });
    }
    await h.writer.publish(curator, id, { rev: sent.rev });
    expect(await versions(id)).toEqual([2, 1]);
    const { _id } = await h.entry(id);
    expect(await h.revisions.countDocuments({ entryId: _id, versionNumber: 2 })).toBe(1);
  });

  it('still gives one winner when several people publish over an orphan', async () => {
    const { id, rev } = await h.submitted();
    crash();
    await expect(h.writer.publish(h.actors.curator, id, { rev })).rejects.toThrow('crash');
    const { curator, admin } = h.actors;
    const results = await Promise.allSettled(
      [curator, admin, curator, admin, curator, admin].map((a) => h.writer.publish(a, id, { rev })),
    );
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeLessThanOrEqual(1);
    if (!(await h.entry(id)).publishedRevisionId) await h.writer.publish(curator, id, { rev });
    expect(await versions(id)).toEqual([1]);
    expect((await h.as(null).get(`/entries/${id}/versions/1`)).status).toBe(200);
  });

  it('after the pointer moves leaves the new version public', async () => {
    const id = await h.published();
    const real = h.revisions.updateOne.bind(h.revisions) as (...args: unknown[]) => never;
    const spy = jest.spyOn(h.revisions, 'updateOne').mockImplementation((...args: unknown[]) => {
      const update = args[1] as { $set?: { state?: string } };
      if (update.$set?.state === 'superseded') throw new Error('crash');
      return real(...args);
    });
    await h.nextVersion(id, 'Five folds');
    spy.mockRestore();
    const entry = await h.entry(id);
    expect((await h.store.findVersion(entry, 1))?.state).toBe('published');
    expect(await versions(id)).toEqual([2, 1]);
    const list = await h.as(null).get(`/entries?q=${id}`);
    expect(list.body).toMatchObject({ total: 1, items: [{ version: 2 }] });
  });

  it('while opening a copy leaves the entry free to open again', async () => {
    const id = await h.published();
    crash();
    const input = { rev: 1, changeNote: 'x' };
    await expect(h.writer.save(h.actors.owner, id, input)).rejects.toThrow('crash');
    expect((await h.entry(id)).workingRevisionId).toBeNull();
    expect(await h.writer.save(h.actors.owner, id, input)).toMatchObject({ rev: 2 });
  });

  it('while deciding leaves the copy in the queue', async () => {
    const { id, rev } = await h.submitted();
    crash();
    const input = { rev, message: 'Change this' };
    await expect(h.writer.requestChanges(h.actors.curator, id, input)).rejects.toThrow('crash');
    const working = await h.as('owner').get(`/entries/${id}/working`);
    expect(working.body).toMatchObject({ state: 'submitted', rev, messages: [] });
    await h.writer.requestChanges(h.actors.curator, id, input);
  });

  it('while creating leaves no entry', async () => {
    jest.spyOn(h.store, 'insertEntry').mockRejectedValueOnce(new Error('crash'));
    const before = await h.entries.countDocuments();
    await expect(h.writer.create(h.actors.owner, {})).rejects.toThrow('crash');
    expect(await h.entries.countDocuments()).toBe(before);
  });

  it('before the trail is written keeps the change and reports the fault', async () => {
    const { id, rev } = await h.draft();
    jest.spyOn(h.app.get(AuditLog), 'append').mockRejectedValueOnce(new Error('crash'));
    const input = { rev, changeNote: 'Kept' };
    await expect(h.writer.save(h.actors.owner, id, input)).rejects.toThrow('crash');
    const working = await h.as('owner').get(`/entries/${id}/working`);
    expect(working.body).toMatchObject({ rev: rev + 1, changeNote: 'Kept' });
  });
});
