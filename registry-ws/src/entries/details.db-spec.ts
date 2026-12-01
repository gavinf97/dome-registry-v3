import { HttpException } from '@nestjs/common';
import { Types } from 'mongoose';
import { proveDetail } from '../common/copilot-proof';
import { currentDetails } from '../details/definition';
import { DetailsModule } from '../details/details.module';
import { LegacyModule } from '../legacy/legacy.module';
import { COPILOT_RUN_MODEL, CopilotRun } from '../models';
import { LIMITS } from '../schema-document/limits';
import { computeScore } from '../scoring/score';
import { StatsModule } from '../stats/stats.module';
import type { CompareDto, EntryDetailDto, EntryPageDto, WorkingCopyDto } from './dto/views';
import { Harness } from './testing/harness';

const KEY = 'k'.repeat(64);
const PATH = 'dataset/availability';
const links = { path: PATH, key: 'links', value: ['https://example.org/data'] };
const isPublic = { path: PATH, key: 'isPublic', value: 'yes' };

describe('Details', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start([DetailsModule, LegacyModule, StatsModule]);
  });
  afterAll(() => h.stop());

  const refused = async (promise: Promise<unknown>, code: number): Promise<HttpException> => {
    const err = await promise.then(
      () => null,
      (e: unknown) => e as HttpException,
    );
    expect(err?.getStatus?.()).toBe(code);
    return err!;
  };
  const run = async (): Promise<string> => {
    const made = await h.db.model<CopilotRun>(COPILOT_RUN_MODEL).create({
      accountId: new Types.ObjectId(h.actors.owner.accountId),
      provider: 'example',
      model: 'example-model',
      ownKey: false,
      promptVersion: 'p1',
      state: 'done',
      consentVersion: 'c1',
      startedAt: new Date(),
    });
    return String(made._id);
  };
  const publishedWith = async (details: object[]): Promise<string> => {
    const { id, rev } = await h.draft();
    const saved = await h.writer.save(h.actors.owner, id, { rev, details: details as never });
    const sent = await h.writer.submit(h.actors.owner, id, { rev: saved.rev });
    await h.writer.publish(h.actors.curator, id, { rev: sent.rev });
    return id;
  };

  it('gives the definition', async () => {
    const res = await h.as(null).get('/details/schema');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(currentDetails().schema);
  });

  describe('saving', () => {
    it('keeps checked values with their origin, and clears with null', async () => {
      const { id, rev } = await h.draft();
      const res = await h.as('owner').patch(`/entries/${id}/working`, {
        rev,
        details: [
          { ...links, value: [' https://Example.org/data ', '', 'https://example.org/data'] },
          isPublic,
          { path: 'optimization/features', key: 'count', value: 66 },
        ],
      });
      expect(res.status).toBe(200);
      const saved = res.body as WorkingCopyDto;
      expect(saved.details).toEqual({
        [PATH]: { links: ['https://example.org/data'], isPublic: 'yes' },
        'optimization/features': { count: 66 },
      });
      expect(saved.detailsVersion).toBe(currentDetails().schema.version);
      expect(saved.provenance[`${PATH}#links`]).toEqual({ source: 'manual', accepted: true });
      expect(saved.score.total).toBe(1);

      const cleared = await h.as('owner').patch(`/entries/${id}/working`, {
        rev: saved.rev,
        details: [
          { ...isPublic, value: null },
          { path: 'optimization/features', key: 'count', value: null },
        ],
      });
      const after = cleared.body as WorkingCopyDto;
      expect(after.details).toEqual({ [PATH]: { links: ['https://example.org/data'] } });
      expect(after.provenance).not.toHaveProperty([`${PATH}#isPublic`]);
    });

    it('writes nothing when nothing changed, and names what did', async () => {
      const { id, rev } = await h.draft();
      const saved = await h.writer.save(h.actors.owner, id, { rev, details: [links] });
      const same = await h.writer.save(h.actors.owner, id, { rev: saved.rev, details: [links] });
      expect(same.rev).toBe(saved.rev);
      const { _id } = await h.entry(id);
      const event = await h.events.findOne({ stream: String(_id) }).sort({ seq: -1 });
      expect(event).toMatchObject({ action: 'saved', changedFields: [`${PATH}#links`] });
      expect(JSON.stringify(event)).not.toContain('example.org/data');
    });

    it.each([
      [[{ ...links, value: ['javascript:alert(1)'] }], `${PATH}#links`],
      [[{ ...links, value: 'https://example.org' }], `${PATH}#links`],
      [[{ ...isPublic, value: true }], `${PATH}#isPublic`],
      [[{ ...isPublic, value: { $ne: 1 } }], `${PATH}#isPublic`],
      [[{ path: PATH, key: 'isPublic' }], `${PATH}#isPublic`],
      [
        [{ path: 'optimization/features', key: 'count', value: '66' }],
        'optimization/features#count',
      ],
      [[{ path: PATH, key: 'licences', value: ['CC BY 4.0'] }], `${PATH}#licences`],
      [[{ path: PATH, key: 'other', value: 'x' }], `${PATH}#other`],
      [[{ path: 'dataset/other', key: 'links', value: null }], 'dataset/other#links'],
      [[{ path: PATH, key: '__proto__', value: { polluted: 1 } }], `${PATH}#__proto__`],
      [[{ path: PATH, key: 'constructor', value: null }], `${PATH}#constructor`],
      [[{ path: '__proto__', key: 'links', value: [] }], '__proto__#links'],
      [[links, links], `${PATH}#links`],
    ])('gives 400 with problems for %j', async (details, path) => {
      const { id, rev } = await h.draft();
      const res = await h.as('owner').patch(`/entries/${id}/working`, { rev, details });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ statusCode: 400, problems: [{ path }] });
      expect((await h.as('owner').get(`/entries/${id}/working`)).body).toMatchObject({
        rev,
        details: {},
      });
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it.each([
      { details: 'x' },
      { details: { [PATH]: { links: [] } } },
      { details: [5] },
      { details: [{ ...links, acceptedBy: 'me' }] },
      { details: [{ ...links, quoteVerified: true }] },
      { details: [{ ...links, source: 'curator' }] },
      { details: [{ ...links, key: 5 }] },
      { details: [{ ...links, path: 'x'.repeat(101) }] },
      { details: Array.from({ length: 101 }, () => links) },
      { detailsVersion: '9.9.9' },
    ])('refuses the body %j', async (body) => {
      const { id, rev } = await h.draft();
      const res = await h.as('owner').patch(`/entries/${id}/working`, { rev, ...body });
      expect(res.status).toBe(400);
    });

    it('limits all details together', async () => {
      const { id, rev } = await h.draft();
      const { slots, schema } = currentDetails();
      const { maxItems, maxLength } = schema.types.url_list;
      const url = (n: number): string => `https://example.org/${n}/`.padEnd(maxLength, 'x');
      const urls = Array.from({ length: maxItems }, (_, n) => url(n));
      const list = schema.types.text_list;
      const words = Array.from({ length: list.maxItems }, (_, n) =>
        `${n}-`.padEnd(list.maxLength, 'x'),
      );
      const details = slots
        .filter((s) => s.type === 'url_list' || s.type === 'text_list')
        .map(({ path, key, type }) => ({ path, key, value: type === 'url_list' ? urls : words }));
      const size = JSON.stringify(details).length;
      expect(size).toBeGreaterThan(LIMITS.detailsBytes);
      const res = await h.as('owner').patch(`/entries/${id}/working`, { rev, details });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ problems: [{ path: 'details' }] });
    });

    it('opens a working copy of a published entry and leaves the public version', async () => {
      const id = await publishedWith([links]);
      const open = await h.writer.save(h.actors.owner, id, { rev: 1, details: [isPublic] });
      expect(open).toMatchObject({ state: 'draft', details: { [PATH]: { isPublic: 'yes' } } });
      const shown = (await h.as(null).get(`/entries/${id}`)).body as EntryDetailDto;
      expect(shown.details).toEqual({ [PATH]: { links: links.value } });
    });

    it('follows the permissions of the working copy', async () => {
      const { id, rev } = await h.draft();
      const codes = { owner: 200, curator: 404, otherCurator: 404, stranger: 404, suspended: 404 };
      for (const [caller, code] of Object.entries(codes).reverse()) {
        const res = await h
          .as(caller as keyof typeof codes)
          .patch(`/entries/${id}/working`, { rev, details: [links] });
        expect([caller, res.status]).toEqual([caller, code]);
      }
      const nobody = await h.as(null).patch(`/entries/${id}/working`, { rev, details: [links] });
      expect(nobody.status).toBe(401);
    });
  });

  describe('drafts', () => {
    const draft = async (over: object = {}) => {
      const sent = {
        runId: await run(),
        path: PATH,
        key: 'links',
        value: [' https://example.org/data'],
        quote: 'Data are at example.org/data.',
        page: 4,
      };
      return { ...sent, source: 'copilot' as const, proof: proveDetail(KEY, sent, true), ...over };
    };

    it('from Copilot hold their proven evidence and wait for a person', async () => {
      const { id, rev } = await h.draft();
      const saved = await h.writer.save(h.actors.owner, id, { rev, details: [await draft()] });
      expect(saved.details[PATH]?.links).toEqual(['https://example.org/data']);
      expect(saved.provenance[`${PATH}#links`]).toEqual({
        source: 'copilot',
        accepted: false,
        model: 'example-model',
        promptVersion: 'p1',
        quote: 'Data are at example.org/data.',
        page: 4,
        quoteVerified: true,
      });
      expect(saved.problems.map((p) => p.path)).toEqual([`${PATH}#links`]);
      const err = await refused(h.writer.submit(h.actors.owner, id, { rev: saved.rev }), 422);
      expect(err.getResponse()).toMatchObject({ problems: [{ path: `${PATH}#links` }] });

      const accepted = await h.writer.save(h.actors.owner, id, {
        rev: saved.rev,
        details: [{ ...links, accepted: true }],
      });
      expect(accepted.provenance[`${PATH}#links`]).toMatchObject({ accepted: true });
      const sent = await h.writer.submit(h.actors.owner, id, { rev: accepted.rev });
      expect(sent.state).toBe('submitted');
    });

    it('may be cleared in place of accepted', async () => {
      const { id, rev } = await h.draft();
      const saved = await h.writer.save(h.actors.owner, id, { rev, details: [await draft()] });
      const cleared = await h.writer.save(h.actors.owner, id, {
        rev: saved.rev,
        details: [{ ...links, value: null }],
      });
      expect(cleared.problems).toEqual([]);
      await h.writer.submit(h.actors.owner, id, { rev: cleared.rev });
    });

    it('lose their evidence when anything was altered', async () => {
      for (const over of [
        { quote: 'Made up' },
        { page: 5 },
        { value: ['https://example.org/elsewhere'] },
        { proof: undefined },
      ]) {
        const { id, rev } = await h.draft();
        const saved = await h.writer.save(h.actors.owner, id, {
          rev,
          details: [await draft(over)],
        });
        expect(saved.provenance[`${PATH}#links`]).toEqual({
          source: 'copilot',
          accepted: false,
          model: 'example-model',
          promptVersion: 'p1',
          edited: true,
        });
      }
    });

    it('need a run of the same person', async () => {
      const { id, rev } = await h.draft();
      const details = [await draft({ runId: new Types.ObjectId().toHexString() })];
      await refused(h.writer.save(h.actors.owner, id, { rev, details }), 422);
    });

    it('keep their origin when a person edits them', async () => {
      const { id, rev } = await h.draft();
      const saved = await h.writer.save(h.actors.owner, id, { rev, details: [await draft()] });
      const edited = await h.writer.save(h.actors.owner, id, {
        rev: saved.rev,
        details: [{ ...links, value: ['https://example.org/other'] }],
      });
      expect(edited.provenance[`${PATH}#links`]).toMatchObject({
        source: 'copilot',
        edited: true,
        accepted: true,
      });
    });

    it('from a token stay unaccepted and never replace a person', async () => {
      const { id, rev } = await h.draft();
      const { ownerToken, owner } = h.actors;
      const drafted = await h.writer.save(ownerToken, id, {
        rev,
        details: [{ ...links, source: 'manual', accepted: true }],
      });
      expect(drafted.provenance[`${PATH}#links`]).toEqual({
        source: 'agent_skill',
        accepted: false,
      });
      const mine = await h.writer.save(owner, id, { rev: drafted.rev, details: [isPublic] });
      for (const value of ['no', null])
        await refused(
          h.writer.save(ownerToken, id, { rev: mine.rev, details: [{ ...isPublic, value }] }),
          422,
        );
      await refused(h.writer.submit(owner, id, { rev: mine.rev }), 422);
    });
  });

  describe('review', () => {
    it('lets a curator correct a submitted copy and a published version', async () => {
      const { id, rev } = await h.submitted();
      const { curator } = h.actors;
      const corrected = (await h.writer.correct(curator, id, {
        rev,
        details: [isPublic],
        reason: 'Stated in the paper',
      })) as WorkingCopyDto;
      expect(corrected.details).toEqual({ [PATH]: { isPublic: 'yes' } });
      expect(corrected.provenance[`${PATH}#isPublic`]).toEqual({
        source: 'curator',
        accepted: true,
      });
      await h.writer.publish(curator, id, { rev: corrected.rev });
      const detail = (await h.writer.correct(curator, id, {
        rev: 1,
        details: [{ ...isPublic, value: 'no' }],
        reason: 'Now private',
      })) as EntryDetailDto;
      expect(detail).toMatchObject({
        version: 2,
        score: { total: 1 },
        details: { [PATH]: { isPublic: 'no' } },
        versions: [{ version: 2, by: { id: curator.accountId } }, { version: 1 }],
      });
      await refused(
        h.writer.correct(curator, id, {
          rev: 2,
          details: [{ ...isPublic, value: 'no' }],
          reason: 'Same',
        }),
        422,
      );
      await refused(
        h.writer.correct(curator, id, {
          rev: 2,
          details: [{ ...isPublic, value: 'perhaps' }],
          reason: 'x',
        }),
        400,
      );
      const { _id } = await h.entry(id);
      const event = await h.events.findOne({ stream: String(_id) }).sort({ seq: -1 });
      expect(event?.changedFields).toEqual([`${PATH}#isPublic`]);
    });

    it('refuses to publish a drafted detail that nobody accepted', async () => {
      const { id, rev } = await h.submitted();
      const { workingRevisionId } = await h.entry(id);
      await h.revisions.updateOne(
        { _id: workingRevisionId },
        {
          $set: {
            details: { [PATH]: { isPublic: 'yes' } },
            [`provenance.${PATH}#isPublic`]: { source: 'copilot' },
          },
        },
      );
      await refused(h.writer.publish(h.actors.curator, id, { rev }), 422);
    });

    it.each(['requestChanges', 'reject'] as const)('%s keeps details', async (method) => {
      const { id, rev } = await h.draft();
      const { owner, curator } = h.actors;
      const saved = await h.writer.save(owner, id, { rev, details: [links] });
      const sent = await h.writer.submit(owner, id, { rev: saved.rev });
      const back = await h.writer[method](curator, id, { rev: sent.rev, message: 'See this' });
      expect(back.details).toEqual(saved.details);
      const revised = await h.writer.save(owner, id, { rev: back.rev, changeNote: 'x' });
      expect(revised.details).toEqual(saved.details);
    });
  });

  describe('versions', () => {
    it('are compared, restored and shown with their own details', async () => {
      const id = await publishedWith([links, isPublic]);
      const { owner, curator } = h.actors;
      const open = await h.writer.save(owner, id, {
        rev: 1,
        details: [
          { ...links, value: null },
          { ...isPublic, value: 'not_reported' },
        ],
      });
      const sent = await h.writer.submit(owner, id, { rev: open.rev, changeNote: 'Removed' });
      const taken = await h.writer.unsubmit(owner, id, { rev: sent.rev });
      expect(taken.details).toEqual(open.details);
      const again = await h.writer.submit(owner, id, { rev: taken.rev });
      await h.writer.publish(curator, id, { rev: again.rev });

      const res = await h.as(null).get(`/entries/${id}/compare?from=1&to=2`);
      expect((res.body as CompareDto).fields.slice(29)).toEqual([
        { path: `${PATH}#isPublic`, before: 'Yes', after: 'Not reported', changed: true },
        { path: `${PATH}#links`, before: links.value[0], after: '', changed: true },
      ]);
      const first = (await h.as(null).get(`/entries/${id}/versions/1`)).body as EntryDetailDto;
      expect(first.details).toEqual({ [PATH]: { links: links.value, isPublic: 'yes' } });

      const { _id } = await h.entry(id);
      const event = await h.events.findOne({
        stream: String(_id),
        action: 'published',
        'detail.version': 2,
      });
      expect(event?.changedFields).toEqual([`${PATH}#isPublic`, `${PATH}#links`]);

      const restored = await h.writer.restoreVersion(curator, id, { version: 1, reason: 'Better' });
      expect(restored.details).toEqual(first.details);
      const third = await h.writer.publish(curator, id, { rev: restored.rev });
      expect(third.details).toEqual(first.details);
    });

    it('are exported, and follow the rules for who may read', async () => {
      const id = await publishedWith([links]);
      const res = await h.as(null).get(`/entries/${id}/details.json`);
      expect(res.body).toEqual({
        entry: id,
        version: 1,
        detailsVersion: currentDetails().schema.version,
        details: { [PATH]: { links: links.value } },
      });
      await h.writer.hideVersion(h.actors.admin, id, { version: 1, reason: 'Private' });
      const hidden = await h.as(null).get(`/entries/${id}/details.json`);
      expect(hidden.status).toBe(410);
      expect(hidden.text).not.toContain('example.org/data');

      const draft = await h.draft();
      expect((await h.as(null).get(`/entries/${draft.id}/details.json`)).status).toBe(404);
      expect((await h.as('owner').get(`/entries/${draft.id}/details.json`)).body).toMatchObject({
        version: 0,
        details: {},
      });
    });

    it('from before details existed read as empty, and take details', async () => {
      const id = await h.published();
      await h.revisions.collection.updateMany({}, { $unset: { details: 1 } });
      const { publishedRevisionId } = await h.entry(id);
      const stored = await h.revisions.findById(publishedRevisionId).lean();
      expect(stored).not.toHaveProperty('details');
      expect((await h.as(null).get(`/entries/${id}`)).body).toMatchObject({ details: {} });
      expect((await h.as(null).get(`/entries/${id}/details.json`)).body).toMatchObject({
        details: {},
      });
      expect((await h.as('owner').get(`/entries/${id}/working`)).body).toMatchObject({
        details: {},
      });
      const open = await h.writer.save(h.actors.owner, id, { rev: 1, details: [links] });
      expect(open.details).toEqual({ [PATH]: { links: links.value } });
    });

    it('lose their details when the entry is purged', async () => {
      const id = await publishedWith([links]);
      const { _id } = await h.entry(id);
      await h.writer.purge(h.actors.admin, id, { confirm: id, reason: 'Legal request' });
      expect(await h.revisions.countDocuments({ entryId: _id })).toBe(0);
      const res = await h.as(null).get(`/entries/${id}/details.json`);
      expect(res.status).toBe(410);
      expect(res.text).not.toContain('example.org/data');
    });
  });

  describe('never change', () => {
    const PUBLIC = (id: string): string[] => [
      `/entries/${id}/schema.json`,
      `/entries/${id}/jsonld`,
      `/review/${id}`,
      `/markup/${id}`,
      '/review?text=%20&limit=1000',
      '/review?text=example&limit=1000',
      '/review?isAiGenerated=false',
      '/review/latest',
      '/review/total',
    ];

    it('the score, the old routes or the v1.0.0 export, byte for byte', async () => {
      const id = await h.published();
      const { publishedRevisionId } = await h.entry(id);
      const read = async (): Promise<string[]> =>
        Promise.all(
          PUBLIC(id).map(async (path) => {
            const res = await h.as(null).get(path).responseType('text');
            expect(res.status).toBe(200);
            return (res.body as Buffer).toString();
          }),
        );
      const plain = await h.revisions.findById(publishedRevisionId).lean();
      const before = await read();
      const details: Record<string, Record<string, unknown>> = {};
      const provenance: Record<string, unknown> = { ...plain!.provenance };
      const samples = {
        yes_no: 'yes',
        integer: 7,
        text: 'Example text',
        text_list: ['Example one', 'Example two'],
        url_list: ['https://example.org/x'],
        licence_list: ['MIT'],
      };
      for (const { path, key, type, id: name } of currentDetails().slots) {
        (details[path] ??= {})[key] = samples[type];
        provenance[name] = { source: 'copilot', acceptedBy: new Types.ObjectId() };
      }
      await h.revisions.updateOne({ _id: publishedRevisionId }, { $set: { details, provenance } });
      const shown = (await h.as(null).get(`/entries/${id}`)).body as EntryDetailDto;
      expect(Object.values(shown.details).flatMap((d) => Object.keys(d))).toHaveLength(
        currentDetails().slots.length,
      );
      expect(await read()).toEqual(before);
      // The list must say that a tool drafted something here, though the old mark stays as it was.
      const list = (await h.as(null).get(`/entries?q=${id}`)).body as EntryPageDto;
      expect(list.items).toMatchObject([{ id, isAiGenerated: false, authorship: 'ai' }]);
      expect(shown.score).toEqual(computeScore(plain!.content));
    });

    it('the AI mark, which the old routes and the export hold', async () => {
      const { id, rev } = await h.draft();
      const { owner, ownerToken, curator } = h.actors;
      const drafted = await h.writer.save(ownerToken, id, { rev, details: [links] });
      expect((await h.entry(id)).isAiGenerated).toBe(false);
      const accepted = await h.writer.save(owner, id, {
        rev: drafted.rev,
        details: [{ ...links, accepted: true }],
      });
      const sent = await h.writer.submit(owner, id, { rev: accepted.rev });
      await h.writer.publish(curator, id, { rev: sent.rev });
      expect((await h.entry(id)).isAiGenerated).toBe(false);
      expect((await h.as(null).get(`/entries/${id}/schema.json`)).body).toMatchObject({
        isAiGenerated: false,
      });
    });

    it('the stored score when only details are saved', async () => {
      const { id, rev } = await h.draft();
      const stored = async () =>
        JSON.stringify(
          (await h.revisions.findById((await h.entry(id)).workingRevisionId).lean())?.score,
        );
      const before = await stored();
      await h.writer.save(h.actors.owner, id, { rev, details: [links, isPublic] });
      expect(await stored()).toBe(before);
    });
  });
});
