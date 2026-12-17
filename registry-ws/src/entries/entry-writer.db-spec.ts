import { proveAnswer } from '../common/copilot-proof';
import { HttpException } from '@nestjs/common';
import { Types } from 'mongoose';
import { COPILOT_RUN_MODEL, CopilotRun, NOTE_MODEL, Revision } from '../models';
import { DraftExpiry } from './draft-expiry';
import type { EntryDetailDto, WorkingCopyDto } from './dto/views';
import { J1, J2 } from './testing/fakes';
import { DOI, Harness, OTHER_DOI } from './testing/harness';

const status = (code: number) => (err: unknown) =>
  expect((err as HttpException).getStatus?.()).toBe(code);
const refused = async (promise: Promise<unknown>, code: number): Promise<HttpException> => {
  const err = await promise.then(
    () => null,
    (e: unknown) => e as HttpException,
  );
  status(code)(err);
  return err!;
};

describe('EntryWriter', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start();
  });
  beforeEach(() => {
    h.alerts.sent = [];
    h.resolver.down = false;
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => h.stop());

  describe('create', () => {
    it('takes the journal from the identifier and ignores one in the body', async () => {
      const made = await h.writer.create(h.actors.owner, {
        identifier: DOI,
        publication: { title: 'My own title', journal: J2.name, doi: OTHER_DOI },
      });
      expect(made).toMatchObject({
        state: 'draft',
        rev: 1,
        journalRef: { id: J1.id, name: J1.name },
        journalSource: 'identifier',
        publication: { title: 'My own title', journal: J1.name, doi: DOI },
      });
      expect(made.id).toMatch(/^[0-9a-z]{10}$/);
      expect(await h.actions(made.id)).toEqual(['created']);
    });

    it('resolves a typed DOI, and needs none at all', async () => {
      const typed = await h.writer.create(h.actors.owner, {
        publication: { title: 'Typed', doi: `https://doi.org/${OTHER_DOI}` },
      });
      expect(typed.journalRef?.id).toBe(J2.id);
      expect(typed.publication.doi).toBe(OTHER_DOI);
      const empty = await h.writer.create(h.actors.owner, {});
      expect(empty).toMatchObject({ journalSource: 'none', journalRef: undefined });
    });

    it('says when nothing was found or the lookup is away', async () => {
      await refused(h.writer.create(h.actors.owner, { identifier: '10.1000/none' }), 422);
      h.resolver.down = true;
      await refused(h.writer.create(h.actors.owner, { identifier: DOI }), 503);
      const typed = await h.writer.create(h.actors.owner, { publication: { doi: DOI } });
      expect(typed.journalSource).toBe('none');
      h.resolver.down = false;
      const again = await h.writer.save(h.actors.owner, typed.id, {
        rev: typed.rev,
        publication: { title: 'Now with a title' },
      });
      expect(again.journalRef?.id).toBe(J1.id);
    });

    it('is refused to a suspended account', () =>
      refused(h.writer.create(h.actors.suspended, {}), 403));

    it('tries another short id when one is taken', async () => {
      const real = h.store.insertEntry.bind(h.store);
      const insert = jest.spyOn(h.store, 'insertEntry');
      insert.mockResolvedValueOnce(false).mockImplementation(real);
      await h.writer.create(h.actors.owner, {});
      const ids = insert.mock.calls.map(([e]) => e.shortid);
      expect(new Set(ids).size).toBe(2);
    });
  });

  describe('save', () => {
    it('keeps named fields only and counts the score again', async () => {
      const { id, rev } = await h.draft();
      const saved = await h.writer.save(h.actors.owner, id, {
        rev,
        publication: { tags: [' protein ', 'protein', ''] },
        answers: [{ path: 'model/output', value: ' Classes\u0000 ' }],
      });
      expect(saved.rev).toBe(rev + 1);
      expect(saved.score.total).toBe(2);
      expect(saved.content.model.output).toBe('Classes');
      expect(saved.publication.tags).toEqual(['protein']);
      expect(saved.provenance['model/output']).toEqual({ source: 'manual', accepted: true });
      const stored = await h.revisions.findById((await h.entry(id)).workingRevisionId).lean();
      expect(stored?.score.total).toBe(2);
    });

    it('lets one of several simultaneous saves win and tells the others', async () => {
      const { id, rev } = await h.draft();
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, (_, i) =>
          h.writer.save(h.actors.owner, id, {
            rev,
            answers: [{ path: 'model/output', value: `Try ${i}` }],
          }),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      const body = (lost.reason as HttpException).getResponse();
      expect(body).toMatchObject({
        statusCode: 409,
        current: { rev: rev + 1, updatedByName: 'A registered user' },
      });
    });

    it('writes nothing when nothing changed', async () => {
      const { id, rev } = await h.draft();
      const before = await h.actions(id);
      const same = await h.writer.save(h.actors.owner, id, {
        rev,
        answers: [{ path: 'dataset/provenance', value: 'UniProt, release 2024_01' }],
      });
      expect(same.rev).toBe(rev);
      expect(await h.actions(id)).toEqual(before);
    });

    it('opens a working copy of a published entry on the first change and not before', async () => {
      const id = await h.published();
      await h.writer.save(h.actors.owner, id, { rev: 1 });
      expect((await h.entry(id)).workingRevisionId).toBeNull();
      await refused(h.writer.save(h.actors.owner, id, { rev: 0, changeNote: 'x' }), 409);
      const saves = await Promise.allSettled(
        ['a', 'b'].map((changeNote) => h.writer.save(h.actors.owner, id, { rev: 1, changeNote })),
      );
      expect(saves.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
      const won = saves.find(
        (s) => s.status === 'fulfilled',
      ) as PromiseFulfilledResult<WorkingCopyDto>;
      expect(won.value).toMatchObject({ state: 'draft', rev: 2, publishedVersion: 1 });
      expect((await h.as(null).get(`/entries/${id}`)).body).toMatchObject({ version: 1 });
    });

    it('can open a working copy without a change', async () => {
      const id = await h.published();
      const open = await h.writer.openWorking(h.actors.owner, id, { rev: 1 });
      expect(open).toMatchObject({ state: 'draft', rev: 2 });
      expect(await h.writer.openWorking(h.actors.owner, id, { rev: 2 })).toMatchObject({ rev: 2 });
    });

    it('refuses changes while the entry is with the reviewers', async () => {
      const { id, rev } = await h.submitted();
      const err = await refused(h.writer.save(h.actors.owner, id, { rev, changeNote: 'x' }), 409);
      expect(err.message).toContain('back from the reviewers');
    });

    it('moves an unpublished entry with its identifier, and not a published one', async () => {
      const draft = await h.draft();
      const moved = await h.writer.save(h.actors.owner, draft.id, {
        rev: draft.rev,
        publication: { doi: OTHER_DOI },
      });
      expect(moved.journalRef?.id).toBe(J2.id);
      const unknown = await h.writer.save(h.actors.owner, draft.id, {
        rev: moved.rev,
        publication: { doi: '10.1000/unknown' },
      });
      expect(unknown).toMatchObject({ journalRef: undefined, journalSource: 'none' });

      const id = await h.published();
      const edited = await h.writer.save(h.actors.owner, id, {
        rev: 1,
        publication: { doi: OTHER_DOI },
      });
      expect(edited.journalRef?.id).toBe(J1.id);
      const sent = await h.writer.submit(h.actors.owner, id, {
        rev: edited.rev,
        changeNote: 'Corrected the DOI',
      });
      await h.writer.publish(h.actors.curator, id, { rev: sent.rev });
      expect((await h.entry(id)).journalId).toBe(J2.id);
      const { _id } = await h.entry(id);
      const event = await h.events.findOne({
        stream: String(_id),
        action: 'published',
        'detail.version': 2,
      });
      expect(event?.actorRole).toBe('curator');
    });

    it('does not lose a save when the lookup is away, and checks before sending', async () => {
      const { id, rev } = await h.draft();
      h.resolver.down = true;
      const saved = await h.writer.save(h.actors.owner, id, {
        rev,
        publication: { doi: OTHER_DOI },
      });
      expect(saved.publication.doi).toBe(OTHER_DOI);
      await refused(h.writer.submit(h.actors.owner, id, { rev: saved.rev }), 503);
      h.resolver.down = false;
      const sent = await h.writer.submit(h.actors.owner, id, { rev: saved.rev });
      expect(sent.journalRef?.id).toBe(J2.id);
      expect(h.alerts.sent.some((a) => a.to === `reviewers:${J2.id}`)).toBe(true);
    });

    it('keeps a journal that an admin set', async () => {
      const { id, rev } = await h.draft();
      await h.writer.setJournal(h.actors.admin, id, { journalId: J2.id, reason: 'Checked' });
      const saved = await h.writer.save(h.actors.owner, id, {
        rev,
        publication: { doi: '10.1000/unknown' },
      });
      expect(saved).toMatchObject({ journalRef: { id: J2.id }, journalSource: 'admin' });
    });

    it('refuses a locked entry', async () => {
      const { id, rev } = await h.draft();
      await h.writer.lock(h.actors.admin, id, { locked: true, reason: 'Checking' });
      const err = await refused(h.writer.save(h.actors.owner, id, { rev, changeNote: 'x' }), 403);
      expect(err.message).toContain('locked');
      await h.writer.lock(h.actors.admin, id, { locked: false, reason: 'Done' });
      await h.writer.save(h.actors.owner, id, { rev, changeNote: 'x' });
    });
  });

  describe('drafted answers', () => {
    const run = async (over: object = {}): Promise<string> => {
      const made = await h.db.model<CopilotRun>(COPILOT_RUN_MODEL).create({
        accountId: h.actors.owner.accountId,
        provider: 'example',
        model: 'example-model',
        ownKey: false,
        promptVersion: 'p1',
        state: 'done',
        consentVersion: 'c1',
        startedAt: new Date(),
        ...over,
      });
      return String(made._id);
    };

    it('takes the model and prompt from the run and waits for a person', async () => {
      const { id, rev } = await h.draft();
      const answer = { path: 'model/output', value: 'Classes', source: 'copilot' as const };
      const copilotSent = {
        runId: await run(),
        path: answer.path,
        value: answer.value,
        quote: 'We predict classes.',
        page: 3,
      };
      const drafted = await h.writer.save(h.actors.owner, id, {
        rev,
        answers: [
          {
            ...copilotSent,
            source: 'copilot',
            proof: proveAnswer('k'.repeat(64), copilotSent, true),
          },
        ],
      });
      expect(drafted.provenance['model/output']).toEqual({
        source: 'copilot',
        accepted: false,
        model: 'example-model',
        promptVersion: 'p1',
        quote: 'We predict classes.',
        page: 3,
        quoteVerified: true,
      });
      expect((await h.entry(id)).isAiGenerated).toBe(true);
      const err = await refused(h.writer.submit(h.actors.owner, id, { rev: drafted.rev }), 422);
      expect(err.getResponse()).toMatchObject({ problems: [{ path: 'model/output' }] });

      const accepted = await h.writer.save(h.actors.owner, id, {
        rev: drafted.rev,
        answers: [{ path: 'model/output', value: 'Classes', accepted: true }],
      });
      expect(accepted.provenance['model/output']?.accepted).toBe(true);
      const sent = await h.writer.submit(h.actors.owner, id, { rev: accepted.rev });
      expect(sent.state).toBe('submitted');
    });

    it('refuses a run of another person or another entry', async () => {
      const { id, rev } = await h.draft();
      for (const over of [{ accountId: new Types.ObjectId() }, { entryId: new Types.ObjectId() }]) {
        const answers = [
          { path: 'model/output', value: 'x', source: 'copilot' as const, runId: await run(over) },
        ];
        await refused(h.writer.save(h.actors.owner, id, { rev, answers }), 422);
      }
    });

    it('lets a token write drafts only, and never over a person', async () => {
      const { id, rev } = await h.draft();
      const { ownerToken } = h.actors;
      const drafted = await h.writer.save(ownerToken, id, {
        rev,
        answers: [{ path: 'model/output', value: 'Classes', source: 'manual', accepted: true }],
      });
      expect(drafted.provenance['model/output']).toEqual({
        source: 'agent_skill',
        accepted: false,
      });
      await refused(
        h.writer.save(ownerToken, id, {
          rev: drafted.rev,
          answers: [{ path: 'dataset/provenance', value: 'Replaced' }],
        }),
        422,
      );
      await refused(h.writer.submit(ownerToken, id, { rev: drafted.rev }), 403);
      const { _id } = await h.entry(id);
      const event = await h.events.findOne({ stream: String(_id), viaToken: true });
      expect(event?.actorRole).toBe('owner');
    });

    it('checks acceptance again at publication', async () => {
      const { id, rev } = await h.submitted();
      const { workingRevisionId } = await h.entry(id);
      await h.revisions.updateOne(
        { _id: workingRevisionId },
        { $set: { provenance: { 'dataset/provenance': { source: 'copilot' } } } },
      );
      await refused(h.writer.publish(h.actors.curator, id, { rev }), 422);
    });
  });

  describe('submit, unsubmit and discard', () => {
    it('lists every problem', async () => {
      const made = await h.writer.create(h.actors.owner, {});
      const err = await refused(h.writer.submit(h.actors.owner, made.id, { rev: made.rev }), 422);
      const { problems } = err.getResponse() as { problems: { path: string }[] };
      expect(problems.map((p) => p.path).sort()).toEqual([
        'content',
        'publication/title',
        'publication/year',
      ]);
    });

    it('tells the owner and the reviewers of the journal', async () => {
      const { id } = await h.submitted();
      expect(h.alerts.sent.map((a) => [a.to, a.template])).toEqual([
        [h.actors.owner.accountId, 'submission-received'],
        [`reviewers:${J1.id}`, 'new-submission'],
      ]);
      expect(h.alerts.sent[0]?.data).toEqual({
        shortid: id,
        journal: J1.name,
        title: 'A model for examples',
        url: `https://registry.example.org/review/${id}`,
      });
    });

    it('takes an entry back without changing what was sent', async () => {
      const { id, rev } = await h.submitted();
      const sentId = (await h.entry(id)).workingRevisionId;
      const draft = await h.writer.unsubmit(h.actors.owner, id, { rev });
      expect(draft).toMatchObject({ state: 'draft', rev: rev + 1 });
      expect((await h.entry(id)).workingRevisionId).not.toEqual(sentId);
      await refused(h.writer.publish(h.actors.curator, id, { rev }), 409);
    });

    it('says which state stops an action', async () => {
      const draft = await h.draft();
      const early = await refused(h.writer.publish(h.actors.admin, draft.id, draft), 409);
      expect(early.message).toContain('is a draft');
      const sent = await h.submitted();
      const late = await refused(h.writer.discard(h.actors.owner, sent.id, sent), 409);
      expect(late.message).toContain('with the reviewers');
    });

    it('discards a draft, and an entry that was never published disappears', async () => {
      const { id, rev } = await h.draft();
      await refused(h.writer.discard(h.actors.owner, id, { rev: rev - 1 }), 409);
      await h.writer.discard(h.actors.owner, id, { rev });
      await refused(h.writer.save(h.actors.owner, id, { rev, changeNote: 'x' }), 404);
      const mine = await h.as('owner').get('/my/entries?limit=100');
      expect((mine.body as { items: { id: string }[] }).items.map((i) => i.id)).not.toContain(id);

      const published = await h.published();
      const open = await h.writer.save(h.actors.owner, published, { rev: 1, changeNote: 'x' });
      await h.writer.discard(h.actors.owner, published, { rev: open.rev });
      expect(await h.writer.save(h.actors.owner, published, { rev: 1 })).toMatchObject({
        state: 'published',
        rev: 1,
      });
    });

    it('discards only drafts that were never sent and have not changed for a year', async () => {
      const age = async (shortid: string, days: number): Promise<void> => {
        const { _id } = await h.entry(shortid);
        const updatedAt = new Date(Date.now() - days * 86_400_000);
        await h.entries.collection.updateOne({ _id }, { $set: { updatedAt } });
        await h.revisions.collection.updateMany({ entryId: _id }, { $set: { updatedAt } });
      };
      const old = await h.draft();
      const recent = await h.draft();
      const sent = await h.submitted();
      const returned = await h.submitted();
      await h.writer.unsubmit(h.actors.owner, returned.id, returned);
      const published = await h.published();
      await h.writer.save(h.actors.owner, published, { rev: 1, changeNote: 'x' });
      for (const id of [old.id, sent.id, returned.id, published]) await age(id, 366);
      await age(recent.id, 360);

      const expiry = h.app.get(DraftExpiry);
      expect(await expiry.run()).toBe(1);
      expect((await h.entry(old.id)).workingRevisionId).toBeNull();
      expect((await h.actions(old.id)).at(-1)).toBe('discarded');
      for (const id of [recent.id, sent.id, returned.id, published])
        expect((await h.entry(id)).workingRevisionId).not.toBeNull();
      expect(await expiry.run()).toBe(0);
    });

    it('does not let a save and a submit both use the same copy', async () => {
      const { id, rev } = await h.draft();
      const results = await Promise.allSettled([
        h.writer.save(h.actors.owner, id, {
          rev,
          answers: [{ path: 'model/output', value: 'Late change' }],
        }),
        h.writer.submit(h.actors.owner, id, { rev }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
  });

  describe('decisions', () => {
    it('publishes the next version and tells the owner', async () => {
      const { id, rev } = await h.submitted();
      h.alerts.sent = [];
      const detail = await h.writer.publish(h.actors.curator, id, { rev, note: 'Thank you' });
      expect(detail).toMatchObject({ status: 'published', version: 1, versions: [{ version: 1 }] });
      expect(h.alerts.sent.map((a) => a.template)).toEqual(['approved']);
      expect(await h.actions(id)).toEqual(['created', 'saved', 'submitted', 'published']);
      const { _id, workingRevisionId } = await h.entry(id);
      expect(workingRevisionId).toBeNull();
      expect(await h.db.model(NOTE_MODEL).countDocuments({ entryId: _id })).toBe(1);
    });

    it('keeps each version as it was published', async () => {
      const id = await h.published();
      await h.nextVersion(id, 'Five folds');
      const entry = await h.entry(id);
      const [one, two] = await Promise.all([1, 2].map((n) => h.store.findVersion(entry, n)));
      expect(one).toMatchObject({ state: 'superseded', score: { total: 1 } });
      expect(two).toMatchObject({ state: 'published', score: { total: 2 } });
      expect(one?.content.dataset.splits).toBe('');
    });

    it.each([
      ['returnToDraft', 'draft', 'returned'],
      ['reject', 'rejected', 'rejected'],
    ] as const)('%s returns the copy with a message', async (method, state, template) => {
      const { id, rev } = await h.submitted();
      h.alerts.sent = [];
      const decided = await h.writer[method](h.actors.curator, id, { rev, message: 'See split' });
      expect(decided).toMatchObject({
        state,
        messages: [{ text: 'See split', audience: 'owner' }],
      });
      expect(h.alerts.sent.map((a) => a.template)).toEqual([template]);
      const kept = await h.entry(id);
      const revised = await h.writer.save(h.actors.owner, id, {
        rev: decided.rev,
        answers: [{ path: 'dataset/splits', value: 'Five folds' }],
      });
      expect(revised.state).toBe('draft');
      if (method === 'reject') {
        const before = await h.revisions.findById(kept.workingRevisionId).lean();
        expect(before?.content.dataset.splits).toBe('');
      }
      const sent = await h.writer.submit(h.actors.owner, id, { rev: revised.rev });
      expect(sent.state).toBe('submitted');
    });

    it('shows the author the message until the entry is sent again', async () => {
      const { curator, owner } = h.actors;
      const { id, rev } = await h.submitted();
      const back = await h.writer.returnToDraft(curator, id, { rev, message: 'See split' });
      const text = { text: 'See split', from: { id: curator.accountId } };
      expect(back).toMatchObject({ state: 'draft', returned: text });
      const stored = await h.revisions
        .findById((await h.entry(id)).workingRevisionId)
        .lean<Revision>();
      expect(stored?.submittedAt).toBeUndefined();
      expect(await h.actions(id)).toContain('returned');
      const saved = await h.writer.save(owner, id, {
        rev: back.rev,
        answers: [{ path: 'dataset/splits', value: 'Five folds' }],
      });
      expect(saved.returned).toMatchObject(text);
      const sent = await h.writer.submit(owner, id, { rev: saved.rev });
      expect(sent).not.toHaveProperty('returned');
      const again = await h.writer.unsubmit(owner, id, { rev: sent.rev });
      expect(again).not.toHaveProperty('returned');
      const last = await h.revisions
        .findById((await h.entry(id)).workingRevisionId)
        .lean<Revision>();
      expect(last).not.toHaveProperty('decidedBy');
    });

    it('tells the reviewers when an author takes an entry back', async () => {
      const { id, rev } = await h.submitted();
      h.alerts.sent = [];
      await h.writer.unsubmit(h.actors.owner, id, { rev });
      expect(h.alerts.sent).toMatchObject([
        {
          to: `reviewers:${J1.id}`,
          template: 'taken-back',
          data: { shortid: id, journal: J1.name },
        },
      ]);
    });

    it('lets an owner send a returned copy again without a change', async () => {
      const { id, rev } = await h.submitted();
      const back = await h.writer.returnToDraft(h.actors.curator, id, { rev, message: 'Why?' });
      const sent = await h.writer.submit(h.actors.owner, id, { rev: back.rev });
      expect(sent).toMatchObject({ state: 'submitted', rev: back.rev + 1 });
      await h.writer.publish(h.actors.curator, id, { rev: sent.rev });
    });

    it('lets one of several simultaneous decisions win', async () => {
      const { id, rev } = await h.submitted();
      const { curator, admin, owner } = h.actors;
      const results = await Promise.allSettled([
        h.writer.publish(curator, id, { rev }),
        h.writer.reject(admin, id, { rev, message: 'No' }),
        h.writer.returnToDraft(curator, id, { rev, message: 'Change' }),
        h.writer.publish(admin, id, { rev }),
        h.writer.unsubmit(owner, id, { rev }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      for (const r of results) if (r.status === 'rejected') status(409)(r.reason);
      const entry = await h.entry(id);
      expect(Boolean(entry.publishedRevisionId)).toBe(entry.publishedVersions === 1);
    });

    it('stops a curator deciding on their own entry', async () => {
      const own = { ...h.actors.owner, curatorOf: [J1.id] };
      const { id, rev } = await h.submitted();
      await refused(h.writer.publish(own, id, { rev }), 403);
      await refused(h.writer.reject(own, id, { rev, message: 'x' }), 403);
      await refused(
        h.writer.correct(own, id, { rev, reason: 'x', publication: { title: 'y' } }),
        403,
      );
    });
  });

  describe('correct', () => {
    it('changes a submitted copy and keeps it in the queue', async () => {
      const { id, rev } = await h.submitted();
      h.alerts.sent = [];
      const corrected = (await h.writer.correct(h.actors.curator, id, {
        rev,
        answers: [{ path: 'dataset/splits', value: 'Five folds' }],
        reason: 'Stated in the methods',
      })) as WorkingCopyDto;
      expect(corrected).toMatchObject({ state: 'submitted', rev: rev + 1 });
      expect(corrected.provenance['dataset/splits']).toEqual({ source: 'curator', accepted: true });
      expect(h.alerts.sent.map((a) => a.template)).toEqual(['corrected']);
      await refused(h.writer.publish(h.actors.curator, id, { rev }), 409);
      await h.writer.publish(h.actors.curator, id, { rev: corrected.rev });
    });

    it('publishes a new version after approval, attributed to the curator', async () => {
      const id = await h.published();
      const detail = (await h.writer.correct(h.actors.curator, id, {
        rev: 1,
        publication: { title: 'The right title' },
        reason: 'Title was wrong',
      })) as EntryDetailDto;
      expect(detail).toMatchObject({
        version: 2,
        title: 'The right title',
        versions: [
          { version: 2, by: { id: h.actors.curator.accountId }, changeNote: 'Title was wrong' },
          { version: 1, by: { id: h.actors.owner.accountId } },
        ],
      });
      await refused(
        h.writer.correct(h.actors.curator, id, {
          rev: 1,
          publication: { title: 'Late' },
          reason: 'x',
        }),
        409,
      );
    });

    it('leaves the owner draft alone and refuses an empty correction', async () => {
      const id = await h.published();
      const open = await h.writer.save(h.actors.owner, id, { rev: 1, changeNote: 'Mine' });
      await h.writer.correct(h.actors.admin, id, {
        rev: 1,
        answers: [{ path: 'model/output', value: 'Classes' }],
        reason: 'Missing',
      });
      const kept = await h.writer.save(h.actors.owner, id, { rev: open.rev });
      expect(kept).toMatchObject({ changeNote: 'Mine', publishedVersion: 2 });
      await refused(h.writer.correct(h.actors.admin, id, { rev: 2, reason: 'x' }), 422);
    });
  });

  describe('status', () => {
    it('removes and restores, and answers the request of the owner', async () => {
      const { owner, admin, curator } = h.actors;
      const id = await h.published();
      await h.writer.requestRemoval(owner, id, { reason: 'Please' });
      expect((await h.entry(id)).withdrawalRequested?.reason).toBe('Please');
      h.alerts.sent = [];
      await refused(h.writer.remove(curator, id, { reason: 'Not mine' }), 403);
      const gone = await h.writer.remove(admin, id, { reason: 'Retracted paper' });
      expect(gone.status).toBe('removed');
      expect(h.alerts.sent.map((a) => a.template)).toEqual(['removed']);
      const stored = await h.entry(id);
      expect(stored.withdrawalRequested).toBeUndefined();
      expect(stored.withdrawn).toMatchObject({ reason: 'Retracted paper', role: 'admin' });
      for (const again of [
        h.writer.remove(admin, id, { reason: 'x' }),
        h.writer.flag(admin, id, { kind: 'other', reason: 'x' }),
        h.writer.requestRemoval(owner, id, { reason: 'x' }),
      ])
        await refused(again, 409);
      expect(await h.revisions.countDocuments({ entryId: stored._id })).toBeGreaterThan(0);
      const back = await h.writer.restore(admin, id, { reason: 'Mistake' });
      expect(back).toMatchObject({ status: 'published', content: gone.content });
      await refused(h.writer.restore(admin, id, { reason: 'x' }), 409);
      expect((await h.actions(id)).slice(-3)).toEqual(['removal-requested', 'removed', 'restored']);
    });

    it('flags, replaces the flag and takes it away', async () => {
      const { admin, curator, owner } = h.actors;
      const id = await h.published();
      await h.writer.requestRemoval(owner, id, { reason: 'Please' });
      h.alerts.sent = [];
      const flagged = await h.writer.flag(curator, id, { kind: 'concern', reason: 'Check data' });
      expect(flagged).toMatchObject({
        status: 'published',
        flag: { kind: 'concern', reason: 'Check data' },
      });
      expect(h.alerts.sent.map((a) => a.template)).toEqual(['flagged']);
      expect((await h.entry(id)).withdrawalRequested).toBeUndefined();
      const again = await h.writer.flag(admin, id, { kind: 'retracted', reason: 'Retracted' });
      expect(again.flag).toMatchObject({ kind: 'retracted' });
      expect((await h.entry(id)).flag).toMatchObject({ role: 'admin' });
      const clear = await h.writer.unflag(curator, id, { reason: 'Sorted' });
      expect(clear).not.toHaveProperty('flag');
      await refused(h.writer.unflag(curator, id, { reason: 'x' }), 409);
      expect((await h.actions(id)).slice(-3)).toEqual(['flagged', 'flagged', 'unflagged']);
    });

    it('needs a published version', async () => {
      const { id } = await h.draft();
      await refused(h.writer.flag(h.actors.admin, id, { kind: 'other', reason: 'x' }), 409);
      await refused(h.writer.remove(h.actors.admin, id, { reason: 'x' }), 409);
      await refused(h.writer.requestRemoval(h.actors.owner, id, { reason: 'x' }), 409);
    });

    it('hides, shows and restores a version', async () => {
      const id = await h.published();
      await h.nextVersion(id, 'Five folds');
      const { curator } = h.actors;
      const hidden = await h.writer.hideVersion(curator, id, { version: 1, reason: 'Private' });
      expect(hidden.versions[1]).toMatchObject({ hidden: true, hiddenReason: 'Private' });
      await refused(h.writer.hideVersion(curator, id, { version: 1, reason: 'x' }), 409);
      await refused(h.writer.hideVersion(curator, id, { version: 3, reason: 'x' }), 404);
      await refused(h.writer.restoreVersion(curator, id, { version: 1, reason: 'x' }), 409);
      await h.writer.unhideVersion(curator, id, { version: 1, reason: 'Cleared' });
      await refused(h.writer.unhideVersion(curator, id, { version: 1, reason: 'x' }), 409);

      const restored = await h.writer.restoreVersion(curator, id, { version: 1, reason: 'Better' });
      expect(restored).toMatchObject({ state: 'submitted', score: { total: 1 } });
      await refused(h.writer.restoreVersion(curator, id, { version: 1, reason: 'x' }), 409);
      const detail = await h.writer.publish(curator, id, { rev: restored.rev });
      expect(detail).toMatchObject({ version: 3, score: { total: 1 } });
    });
  });

  describe('admin', () => {
    it('transfers an entry to an active account', async () => {
      const { id, rev } = await h.draft();
      const { admin, stranger, owner } = h.actors;
      await refused(h.writer.transfer(admin, id, { accountId: 'x', reason: 'x' }), 404);
      const nobody = new Types.ObjectId().toHexString();
      await refused(h.writer.transfer(admin, id, { accountId: nobody, reason: 'x' }), 404);
      await h.writer.transfer(admin, id, { accountId: stranger.accountId, reason: 'New owner' });
      await refused(h.writer.save(owner, id, { rev, changeNote: 'x' }), 404);
      await h.writer.save(stranger, id, { rev, changeNote: 'x' });
    });

    it('sets a known journal, and access follows at once', async () => {
      const { id, rev } = await h.submitted();
      const { admin, curator } = h.actors;
      await refused(h.writer.setJournal(admin, id, { journalId: 'nope', reason: 'x' }), 422);
      await h.writer.setJournal(admin, id, { journalId: null, reason: 'Conference paper' });
      await refused(h.writer.publish(curator, id, { rev }), 404);
      await h.writer.setJournal(admin, id, { journalId: J1.id, reason: 'Found it' });
      await h.writer.publish(curator, id, { rev });
    });

    it('assigns only to people who can review the entry', async () => {
      const { id } = await h.submitted();
      const { admin, curator, stranger } = h.actors;
      h.journals.grants.set(curator.accountId, [J1.id]);
      await refused(h.writer.assign(admin, id, { accountId: stranger.accountId }), 422);
      await h.writer.assign(admin, id, { accountId: curator.accountId });
      expect(String((await h.entry(id)).assignedTo)).toBe(curator.accountId);
      await h.writer.assign(admin, id, { accountId: null });
      expect((await h.entry(id)).assignedTo).toBeUndefined();
    });

    it('purges for good and leaves a tombstone', async () => {
      const id = await h.published();
      const { admin, owner } = h.actors;
      await refused(h.writer.purge(admin, id, { confirm: 'other', reason: 'x' }), 422);
      await refused(h.writer.purge(owner, id, { confirm: id, reason: 'x' }), 404);
      const tombstone = await h.writer.purge(admin, id, { confirm: id, reason: 'Legal request' });
      const entry = await h.entry(id);
      expect(entry).toMatchObject({ ownerId: null, publishedRevisionId: null, normalised: {} });
      expect(await h.revisions.countDocuments({ entryId: entry._id })).toBe(0);
      await refused(h.writer.save(owner, id, { rev: 1, changeNote: 'x' }), 410);
      const again = await h.writer.purge(admin, id, { confirm: id, reason: 'Again' });
      expect(again).toEqual(tombstone);
    });

    it('finishes a purge that stopped half way', async () => {
      const id = await h.published();
      const input = { confirm: id, reason: 'Legal request' };
      jest.spyOn(h.store, 'deleteContent').mockRejectedValueOnce(new Error('away'));
      await expect(h.writer.purge(h.actors.admin, id, input)).rejects.toThrow('away');
      expect((await h.as(null).get(`/entries/${id}`)).status).toBe(410);
      await h.writer.purge(h.actors.admin, id, input);
      const { _id } = await h.entry(id);
      expect(await h.revisions.countDocuments({ entryId: _id })).toBe(0);
    });
  });

  it('never puts an answer into the trail', async () => {
    const id = await h.published();
    const { _id } = await h.entry(id);
    const events = await h.events.find({ stream: String(_id) }).lean();
    expect(JSON.stringify(events)).not.toContain('UniProt');
  });
});
