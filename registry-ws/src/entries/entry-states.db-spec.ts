/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return -- response bodies are untyped */
import { Global, Module } from '@nestjs/common';
import { Types } from 'mongoose';
import { LegacyModule } from '../legacy/legacy.module';
import { NOTE_MODEL } from '../models';
import { ReviewActions, ReviewViews } from '../review/ports';
import { ReviewModule } from '../review/review.module';
import { StatsModule } from '../stats/stats.module';
import { EntriesModule } from './entries.module';
import { EntryViews } from './entry-views';
import { EntryWriter } from './entry-writer';
import { PublicIndex } from './public-index';
import { ActorName, Harness } from './testing/harness';

@Global()
@Module({
  imports: [EntriesModule],
  providers: [
    { provide: ReviewActions, useExisting: EntryWriter },
    { provide: ReviewViews, useExisting: EntryViews },
  ],
  exports: [ReviewActions, ReviewViews],
})
class Bindings {}

const SECRET = 'UniProt, release 2024_01';

/** Rows are written straight to the database here, as an earlier version or another hand left them. */
describe('Entry states', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start([Bindings, ReviewModule, StatsModule, LegacyModule]);
  });
  afterAll(() => h.stop());

  const get = (path: string, as: ActorName | null = null) => h.as(as).get(path);
  const raw = async (shortid: string, update: object): Promise<void> => {
    const { _id } = await h.entry(shortid);
    await h.entries.collection.updateOne({ _id }, update);
  };

  describe.each([
    ['removed here', { role: 'admin' }],
    ['withdrawn before roles were kept', {}],
  ])('an entry %s', (_, role) => {
    let id: string;
    const reason = 'The test set was wrong';
    beforeAll(async () => {
      await h.entries.deleteMany({});
      id = await h.published();
      await h.nextVersion(id, 'Five folds');
      const by = new Types.ObjectId(h.actors.admin.accountId);
      await raw(id, { $set: { withdrawn: { by, at: new Date(), reason, ...role } } });
      await h.app.get(PublicIndex).check();
    });

    const PATHS = ['', '/versions/1', '/versions/2', '/compare?from=1&to=2'];
    PATHS.push('/schema.json', '/details.json');
    it.each(PATHS)('answers 410 with the paper and no answer at %s', async (path) => {
      for (const caller of [null, 'stranger', 'otherCurator'] as const) {
        const res = await get(`/entries/${id}${path}`, caller);
        expect(res.status).toBe(410);
        expect(res.body).toMatchObject({
          message: 'This entry was removed.',
          tombstone: {
            id,
            publication: { title: 'A model for examples' },
            removed: { reason, role: '' },
          },
        });
        // The row was written straight into the database, so it names nobody.
        expect(res.body.tombstone.removed).not.toHaveProperty('by');
        expect(res.text).not.toContain(SECRET);
        expect(res.text).not.toContain('Five folds');
      }
      for (const caller of ['owner', 'curator', 'admin'] as const)
        expect((await get(`/entries/${id}${path}`, caller)).status).toBe(200);
    });

    it('keeps its notice in JSON-LD and its public trail', async () => {
      for (const caller of [null, 'admin'] as const) {
        const ld = await get(`/entries/${id}/jsonld`, caller).responseType('text');
        expect(ld.status).toBe(200);
        const body = (ld.body as Buffer).toString();
        expect(JSON.parse(body)).toMatchObject({
          creativeWorkStatus: 'Removed',
          comment: { text: `This entry was removed. ${reason}` },
          citation: { name: 'A model for examples' },
        });
        for (const word of [SECRET, 'Five folds', 'DOME score', 'schema.json'])
          expect(body).not.toContain(word);
      }
      const trail = await get(`/entries/${id}/trail`);
      expect(trail.status).toBe(200);
      expect(trail.text).not.toContain(SECRET);
    });

    it('is in no list, search, facet, figure, sitemap or old route', async () => {
      for (const start of [false, true]) {
        if (start) await h.app.get(PublicIndex).start();
        for (const query of ['', '?q=uniprot', '?q=folds', `?q=${id}`])
          expect((await get(`/entries${query}`)).body).toMatchObject({
            items: [],
            total: 0,
            facets: { journals: [], years: [], yearRange: null },
          });
      }
      expect((await get('/stats')).body).toMatchObject({ entries: 0, journals: 0 });
      expect((await get('/sitemap')).text).not.toContain(id);
      for (const path of [`/review/${id}`, `/markup/${id}`])
        expect((await get(path)).status).toBe(404);
      for (const path of ['/review?text=uniprot', '/review/total', '/review/latest'])
        expect((await get(path)).text).not.toContain(id);
      expect(Number((await get('/review/total')).text)).toBe(0);
    });

    it('reads as removed for its owner and its reviewers, who cannot change it', async () => {
      const mine = (await get('/my/entries?state=removed', 'owner')).body;
      expect(mine).toMatchObject({ total: 1, items: [{ id, status: 'removed' }] });
      expect((await get('/my/entries?state=published', 'owner')).body.total).toBe(0);
      const queue = (await get('/queue?state=removed', 'curator')).body;
      expect(queue).toMatchObject({
        items: [{ id, status: 'removed' }],
        counts: { removed: 1, published: 0, submitted: 0 },
      });
      expect((await get(`/entries/${id}`, 'owner')).body.status).toBe('removed');
      const working = (await get(`/entries/${id}/working`, 'owner')).body;
      expect(working.can).toMatchObject({ 'entry.edit': false, 'entry.submit': false });
      const reviewing = (await get(`/reviewing/${id}`, 'admin')).body;
      expect(reviewing).toMatchObject({
        published: { status: 'removed' },
        can: { 'entry.remove': true, 'entry.flag': false, 'entry.correct': false },
      });
      expect((await get(`/reviewing/${id}`, 'curator')).body.can['entry.remove']).toBe(false);
      const save = await h.as('owner').patch(`/entries/${id}/working`, { rev: 2, changeNote: 'x' });
      expect(save.status).toBe(403);
      expect(save.body.message).toContain('removed');
    });

    it('comes back whole', async () => {
      const back = await h.as('admin').post(`/reviewing/${id}/restore`, { reason: 'Mistake' });
      expect(back.status).toBe(200);
      const shown = await get(`/entries/${id}`);
      expect(shown.status).toBe(200);
      expect(shown.text).toContain(SECRET);
      expect((await get('/entries?q=uniprot')).body.total).toBe(1);
    });
  });

  it('names nobody when an event was put straight into the trail', async () => {
    const id = await h.published();
    const { _id } = await h.entry(id);
    const by = new Types.ObjectId(h.actors.curator.accountId);
    await raw(id, { $set: { withdrawn: { by, at: new Date(), reason: 'x' } } });
    const { seq, ...last } = (await h.events
      .findOne({ stream: String(_id) })
      .sort({ seq: -1 })
      .lean())!;
    await h.events.collection.insertOne({
      ...last,
      _id: new Types.ObjectId(),
      seq: seq + 1,
      action: 'withdrawn',
      actorRole: 'curator',
      isPublic: true,
    });
    const { body } = await get(`/entries/${id}`);
    expect(body.tombstone.removed.role).toBe('');
    expect(body.tombstone.removed).not.toHaveProperty('by');
  });

  it('names who removed an entry on the site, from the trail', async () => {
    const id = await h.published();
    await h.as('admin').post(`/reviewing/${id}/remove`, { reason: 'Asked for by the authors' });
    const { body } = await get(`/entries/${id}`);
    expect(body.tombstone.removed).toMatchObject({
      role: 'admin',
      reason: 'Asked for by the authors',
      by: { id: h.actors.admin.accountId },
    });
  });

  it('shows a removed entry no publication when its last version is hidden', async () => {
    const id = await h.published();
    await h.writer.hideVersion(h.actors.admin, id, { version: 1, reason: 'Names a patient' });
    await h.writer.remove(h.actors.admin, id, { reason: 'Private' });
    const { body, status } = await get(`/entries/${id}`);
    expect(status).toBe(410);
    expect(body.tombstone).not.toHaveProperty('publication');
    const ld = (await get(`/entries/${id}/jsonld`).responseType('text')).body as Buffer;
    expect(ld.toString()).not.toContain('A model for examples');
    await h.writer.purge(h.actors.admin, id, { confirm: id, reason: 'Legal' });
    expect((await get(`/entries/${id}`)).body.tombstone).not.toHaveProperty('publication');
  });

  it('reads an old purge, which kept nothing', async () => {
    const id = await h.published();
    await raw(id, {
      $set: { purgedAt: new Date(), publishedRevisionId: null, workingRevisionId: null },
    });
    expect((await get(`/entries/${id}`)).body.tombstone).toMatchObject({
      id,
      removed: { role: 'admin' },
    });
  });

  it('keeps the paper of a purged entry that was released, and nothing of one that was not', async () => {
    const released = await h.published();
    const draft = await h.draft();
    for (const id of [released, draft.id])
      await h.writer.purge(h.actors.admin, id, { confirm: id, reason: 'Names a person' });
    const { text } = await get(`/entries/${released}`);
    expect(text).toContain('A model for examples');
    for (const word of [SECRET, 'Names a person', h.actors.admin.accountId])
      expect(text).not.toContain(word);
    expect((await get(`/entries/${draft.id}`)).body.tombstone).not.toHaveProperty('publication');
  });

  describe('an old row with changes requested', () => {
    const old = async (text = 'Please give the split') => {
      const { id, rev } = await h.submitted();
      const { _id, workingRevisionId } = await h.entry(id);
      const decidedBy = new Types.ObjectId(h.actors.curator.accountId);
      const decidedAt = new Date(Date.now() - 86_400_000);
      await h.revisions.collection.updateOne(
        { _id: workingRevisionId! },
        { $set: { state: 'changes_requested', decidedBy, decidedAt } },
      );
      // The message was written a moment after the decision.
      await h.db.model(NOTE_MODEL).create({
        entryId: _id,
        authorId: decidedBy,
        audience: 'owner',
        text,
        createdAt: new Date(decidedAt.getTime() + 40),
      });
      return { id, rev, text };
    };
    const noOldWord = (text: string) => expect(text).not.toContain('changes_requested');

    it('reads as a draft everywhere', async () => {
      await h.entries.deleteMany({});
      const { id, text } = await old();
      const replies = [
        await get(`/entries/${id}`, 'owner'),
        await get(`/entries/${id}/working`, 'owner'),
        await get(`/entries/${id}/schema.json`, 'owner'),
        await get('/my/entries?state=draft', 'owner'),
        await get('/queue?state=draft', 'curator'),
        await get(`/reviewing/${id}`, 'curator'),
      ];
      for (const reply of replies) {
        expect(reply.status).toBe(200);
        noOldWord(reply.text);
      }
      const [detail, working, schema, mine, queue, reviewing] = replies.map((r) => r.body);
      expect(detail).toMatchObject({ status: 'draft' });
      expect(working).toMatchObject({
        state: 'draft',
        returned: { text, from: { id: h.actors.curator.accountId } },
      });
      expect(schema).toMatchObject({ reviewState: 'draft' });
      expect(mine).toMatchObject({ total: 1, items: [{ id, status: 'draft' }] });
      expect(queue).toMatchObject({ items: [{ id, status: 'draft' }], counts: { draft: 1 } });
      expect(reviewing.working.state).toBe('draft');
      expect(reviewing.can['entry.approve']).toBe(false);
      expect((await get('/queue', 'curator')).body.total).toBe(0);
      expect((await get(`/entries/${id}`)).status).toBe(404);
      for (const state of ['changes_requested', 'withdrawn']) {
        expect((await get(`/my/entries?state=${state}`, 'owner')).status).toBe(400);
        expect((await get(`/queue?state=${state}`, 'admin')).status).toBe(400);
      }
    });

    it('keeps its message while it is edited, and is never written again', async () => {
      const { id, rev, text } = await old();
      const saved = await h.writer.save(h.actors.owner, id, {
        rev,
        answers: [{ path: 'dataset/splits', value: 'Five folds' }],
      });
      expect(saved).toMatchObject({ state: 'draft', returned: { text } });
      const { _id, workingRevisionId } = await h.entry(id);
      expect((await h.revisions.findById(workingRevisionId).lean())?.state).toBe('draft');
      const sent = await h.writer.submit(h.actors.owner, id, { rev: saved.rev });
      expect(sent).not.toHaveProperty('returned');
      await h.writer.returnToDraft(h.actors.curator, id, { rev: sent.rev, message: 'Again' });
      expect(await h.revisions.countDocuments({ entryId: _id, state: 'changes_requested' })).toBe(
        0,
      );
    });

    it('can be sent again or discarded as it is', async () => {
      const first = await old();
      expect((await h.writer.submit(h.actors.owner, first.id, { rev: first.rev })).state).toBe(
        'submitted',
      );
      const second = await old();
      await h.writer.discard(h.actors.owner, second.id, { rev: second.rev });
      expect((await get(`/entries/${second.id}`, 'owner')).status).toBe(404);
    });
  });

  describe('a flag', () => {
    let id: string;
    beforeAll(async () => {
      await h.entries.deleteMany({});
      id = await h.published();
      await h
        .as('curator')
        .post(`/reviewing/${id}/flag`, { kind: 'retracted', reason: 'The paper was retracted' });
    });
    const flag = { kind: 'retracted', reason: 'The paper was retracted' };
    const named = { ...flag, role: 'curator' };

    it('is shown with the entry, in lists from memory and from the database', async () => {
      const detail = await get(`/entries/${id}`);
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({ status: 'published', flag: named });
      expect(detail.text).toContain(SECRET);
      for (const start of [false, true]) {
        if (start) await h.app.get(PublicIndex).start();
        expect((await get('/entries')).body.items[0]).toMatchObject({ id, flag });
      }
      expect((await get('/my/entries', 'owner')).body.items[0]).toMatchObject({ id, flag });
      expect((await get('/queue?state=all', 'curator')).body.items[0]).toMatchObject({ id, flag });
      expect((await get(`/entries/${id}/versions/1`)).body).toMatchObject({ flag: named });
    });

    it('is marked in JSON-LD and leaves the schema document and the old routes as they were', async () => {
      const ld = (await get(`/entries/${id}/jsonld`).responseType('text')).body as Buffer;
      expect(JSON.parse(ld.toString())).toMatchObject({
        comment: { text: 'The paper was retracted. The paper was retracted' },
        citation: { creativeWorkStatus: 'Retracted' },
        creativeWorkStatus: 'Published',
      });
      for (const path of [`/entries/${id}/schema.json`, `/review/${id}`]) {
        const reply = await get(path);
        expect(reply.status).toBe(200);
        expect(reply.text).not.toContain('etracted');
      }
    });

    it('is public in the trail, and the role comes from the server', async () => {
      const { events } = (await get(`/entries/${id}/trail`)).body as {
        events: { action: string; role: string; reason?: string }[];
      };
      expect(events.at(-1)).toMatchObject({ action: 'flagged', role: 'curator' });
      const forged = await h
        .as('curator')
        .post(`/reviewing/${id}/flag`, { kind: 'other', reason: 'x', role: 'admin' });
      expect(forged.status).toBe(400);
    });

    it('survives a row with odd values', async () => {
      await raw(id, { $set: { flag: { kind: 'x', by: 'nobody', at: new Date(), reason: 7 } } });
      await h.app.get(PublicIndex).check();
      const { body, status } = await get(`/entries/${id}`);
      expect(status).toBe(200);
      expect(body.flag).toMatchObject({ kind: 'other', reason: '' });
      expect((await get('/entries')).body.items[0].flag).toMatchObject({ kind: 'other' });
    });
  });
});
