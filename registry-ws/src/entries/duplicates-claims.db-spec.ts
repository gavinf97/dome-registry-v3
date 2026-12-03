/* eslint-disable @typescript-eslint/no-unsafe-member-access -- response bodies are untyped */
import { Global, Module } from '@nestjs/common';
import { Types } from 'mongoose';
import { ClaimRequestsController } from '../accounts/claim-requests.controller';
import { ClaimRequestsService } from '../accounts/claim-requests.service';
import { ClaimsService } from '../accounts/claims.service';
import { signIdentity } from '../accounts/identity-signature';
import { AdminClaimsController } from '../admin/admin-claims.controller';
import { ClaimRequestsAdmin } from '../admin/ports';
import { ACCOUNT_MODEL, CLAIM_REQUEST_MODEL, ClaimRequest } from '../models';
import { ReviewActions, ReviewViews } from '../review/ports';
import { ReviewModule } from '../review/review.module';
import { OwnershipTransfer } from '../seams';
import { EntriesModule } from './entries.module';
import { EntryViews } from './entry-views';
import { EntryWriter } from './entry-writer';
import { found } from './testing/fakes';
import { ActorName, Harness } from './testing/harness';

const ORCID = '0000-0002-1825-0097';
const OTHER_ORCID = '0000-0001-5109-3700';
const KEY = 'k'.repeat(64);

/** The parts that the app binds in BindingsModule and AccountsModule. */
@Global()
@Module({
  imports: [EntriesModule],
  controllers: [ClaimRequestsController, AdminClaimsController],
  providers: [
    ClaimsService,
    ClaimRequestsService,
    { provide: ClaimRequestsAdmin, useExisting: ClaimRequestsService },
    { provide: OwnershipTransfer, useExisting: EntryWriter },
    { provide: ReviewActions, useExisting: EntryWriter },
    { provide: ReviewViews, useExisting: EntryViews },
  ],
  exports: [ReviewActions, ReviewViews],
})
class ClaimsParts {}

describe('duplicates and claims', () => {
  let h: Harness;
  let n = 0;

  beforeAll(async () => {
    h = await Harness.start([ClaimsParts, ReviewModule]);
  });
  afterAll(() => h.stop());

  /** A new paper that only this test uses. */
  const paper = (authorOrcids: string[] = []): string => {
    const doi = `10.1000/dup.${++n}`;
    const resolved = found({ doi });
    resolved.publication = {
      ...resolved.publication,
      ...(authorOrcids.length ? { authorOrcids } : {}),
    };
    h.resolver.papers.set(doi, resolved);
    return doi;
  };
  type Body = { body: unknown };
  type Row = { id: string; state: string; entry: { id: string } };
  const items = (res: Body) => (res.body as { items: { id: string }[] }).items;
  const duplicatesOf = (res: Body) =>
    (res.body as { duplicates: { id: string; relation: string }[] }).duplicates;
  const rows = (res: Body) => res.body as Row[];
  const rows1 = (res: Body) => res.body as Row;
  const accounts = () => h.db.model(ACCOUNT_MODEL);
  const requests = () => h.db.model<ClaimRequest>(CLAIM_REQUEST_MODEL);

  /** A direct ORCID login, signed as the login service signs it. */
  async function verify(who: ActorName, orcid: string): Promise<void> {
    const _id = new Types.ObjectId(h.actors[who].accountId);
    const identity = signIdentity(KEY, _id, {
      issuer: 'https://orcid.org',
      subject: orcid,
      provider: 'orcid',
      linkedAt: new Date(),
    });
    await accounts().updateOne({ _id }, { $set: { orcid, identities: [identity] } });
    h.people.verified.set(String(_id), orcid);
  }
  async function unverify(who: ActorName): Promise<void> {
    const _id = new Types.ObjectId(h.actors[who].accountId);
    await accounts().updateOne({ _id }, { $set: { identities: [] }, $unset: { orcid: 1 } });
    h.people.verified.delete(String(_id));
  }

  async function draftAs(who: ActorName, doi: string): Promise<{ id: string; rev: number }> {
    const actor = h.actors[who];
    const made = await h.writer.create(actor, { identifier: doi });
    const saved = await h.writer.save(actor, made.id, {
      rev: made.rev,
      answers: [{ path: 'dataset/provenance', value: 'UniProt, release 2024_01' }],
    });
    return { id: saved.id, rev: saved.rev };
  }
  async function publishedAs(who: ActorName, doi: string): Promise<string> {
    const { id, rev } = await draftAs(who, doi);
    const sent = await h.writer.submit(h.actors[who], id, { rev });
    await h.writer.publish(h.actors.admin, id, { rev: sent.rev });
    return id;
  }
  /** An entry from the first Registry: published, with no owner. */
  async function ownerless(doi: string, over: object = {}): Promise<string> {
    const id = await publishedAs('owner', doi);
    await h.entries.updateOne({ shortid: id }, { $set: { ownerId: null, ...over } });
    return id;
  }
  async function submittedRevision(shortid: string) {
    const entry = await h.entry(shortid);
    return h.revisions.findById(entry.workingRevisionId).lean();
  }

  describe('the mark made when an entry is sent', () => {
    it('is empty when the paper has no other entry', async () => {
      const { id, rev } = await draftAs('stranger', paper());
      await h.as('stranger').post(`/entries/${id}/submit`, { rev }).expect(200);
      const revision = await submittedRevision(id);
      expect(revision?.state).toBe('submitted');
      expect(revision?.possibleDuplicateOf).toEqual([]);
      expect(revision?.submitterIsAuthor).toBe(false);
    });

    it('names released and waiting entries, with the author answer', async () => {
      const doi = paper();
      const released = await publishedAs('owner', doi);
      const waiting = await draftAs('admin', doi);
      await h.writer.submit(h.actors.admin, waiting.id, { rev: waiting.rev });
      const { id, rev } = await draftAs('stranger', doi);
      const res = await h
        .as('stranger')
        .post(`/entries/${id}/submit`, { rev, submitterIsAuthor: true })
        .expect(200);
      // The sender sees only the released entry, and nothing of the stored mark.
      expect(res.body.duplicates).toEqual([
        { id: released, title: 'A model for examples', relation: 'other' },
      ]);
      expect(JSON.stringify(res.body)).not.toContain('possibleDuplicateOf');
      const revision = await submittedRevision(id);
      expect(revision?.possibleDuplicateOf?.map(String).sort()).toEqual(
        [(await h.entry(released))._id, (await h.entry(waiting.id))._id].map(String).sort(),
      );
      expect(revision?.submitterIsAuthor).toBe(true);
    });

    it("never stores or shows another person's unsent draft", async () => {
      const doi = paper();
      const hidden = await draftAs('admin', doi);
      const { id, rev } = await draftAs('stranger', doi);
      const before = await h.as('stranger').get(`/entries/${id}/working`).expect(200);
      expect(before.body.duplicates).toEqual([]);
      const sent = await h.as('stranger').post(`/entries/${id}/submit`, { rev }).expect(200);
      expect(sent.body.duplicates).toEqual([]);
      expect((await submittedRevision(id))?.possibleDuplicateOf).toEqual([]);
      expect(JSON.stringify(sent.body)).not.toContain(hidden.id);
    });

    it('refuses an author answer that is not true or false', async () => {
      const { id, rev } = await draftAs('stranger', paper());
      await h
        .as('stranger')
        .post(`/entries/${id}/submit`, { rev, submitterIsAuthor: 'yes' })
        .expect(400);
    });

    it('is not carried to the next draft', async () => {
      const doi = paper();
      await publishedAs('owner', doi);
      const { id, rev } = await draftAs('stranger', doi);
      const sent = await h.writer.submit(h.actors.stranger, id, { rev, submitterIsAuthor: true });
      await h.writer.unsubmit(h.actors.stranger, id, { rev: sent.rev });
      const draft = await submittedRevision(id);
      expect(draft?.state).toBe('draft');
      expect(draft).not.toHaveProperty('possibleDuplicateOf');
      expect(draft).not.toHaveProperty('submitterIsAuthor');
    });
  });

  describe('for reviewers', () => {
    it('shows the mark, the author answer and links in the queue and on the review page', async () => {
      const doi = paper();
      const released = await publishedAs('owner', doi);
      const { id, rev } = await draftAs('stranger', doi);
      await h.writer.submit(h.actors.stranger, id, { rev, submitterIsAuthor: true });
      const queue = await h.as('curator').get('/queue?duplicate=true&limit=100').expect(200);
      const item = items(queue).find((i) => i.id === id);
      expect(item).toMatchObject({
        possibleDuplicate: true,
        submitterIsAuthor: true,
        duplicates: 1,
        duplicateOf: [{ id: released }],
      });
      const page = await h.as('curator').get(`/reviewing/${id}`).expect(200);
      expect(page.body.duplicateMark).toEqual({ submitterIsAuthor: true });
      expect(page.body.working.duplicates).toEqual([
        expect.objectContaining({ id: released, title: 'A model for examples' }),
      ]);
    });

    it('keeps the duplicate filter from the stored mark when the identifier no longer matches', async () => {
      const doi = paper();
      const released = await publishedAs('owner', doi);
      const { id, rev } = await draftAs('stranger', doi);
      await h.writer.submit(h.actors.stranger, id, { rev });
      // The other entry moves to another paper after the mark was made.
      await h.entries.updateOne({ shortid: released }, { $set: { 'normalised.doi': paper() } });
      const marked = await h.as('curator').get('/queue?duplicate=true&limit=100').expect(200);
      const item = items(marked).find((i) => i.id === id);
      expect(item).toMatchObject({ possibleDuplicate: true, duplicateOf: [{ id: released }] });
      const plain = await h.as('curator').get('/queue?duplicate=false&limit=100').expect(200);
      expect(items(plain).map((i) => i.id)).not.toContain(id);
    });

    it('shows a curator of another journal nothing of the entry', async () => {
      const doi = paper();
      await publishedAs('owner', doi);
      const { id, rev } = await draftAs('stranger', doi);
      await h.writer.submit(h.actors.stranger, id, { rev });
      const queue = await h.as('otherCurator').get('/queue?limit=100').expect(200);
      expect(items(queue).map((i) => i.id)).not.toContain(id);
      await h.as('otherCurator').get(`/reviewing/${id}`).expect(404);
    });
  });

  describe('what a person can do with another entry', () => {
    it('offers edit for their own, claim for a match and a request otherwise', async () => {
      const doi = paper([ORCID]);
      const own = await publishedAs('stranger', doi);
      const free = await ownerless(doi);
      const taken = await publishedAs('owner', doi);
      await verify('stranger', ORCID);
      const { id } = await draftAs('stranger', doi);
      const res = await h.as('stranger').get(`/entries/${id}/working`).expect(200);
      const relation = Object.fromEntries(duplicatesOf(res).map((d) => [d.id, d.relation]));
      expect(relation).toEqual({ [own]: 'own', [free]: 'claimable', [taken]: 'other' });
      await unverify('stranger');
      const after = await h.as('stranger').get(`/entries/${id}/working`).expect(200);
      expect(duplicatesOf(after).find((d) => d.id === free)?.relation).toBe('other');
    });
  });

  describe('claiming at once', () => {
    const claims = () => h.app.get(ClaimsService);

    it("claims an ownerless entry whose paper lists the person's verified iD", async () => {
      const id = await ownerless(paper([OTHER_ORCID, ORCID]));
      await verify('stranger', ORCID);
      const listed = await claims().list(h.actors.stranger);
      expect(listed.map((c) => c.id)).toContain(id);
      expect(await claims().claim(h.actors.stranger, [id])).toEqual({
        claimed: [id],
        refused: [],
      });
      const entry = await h.entry(id);
      expect(String(entry.ownerId)).toBe(h.actors.stranger.accountId);
      expect(await h.actions(id)).toContain('entry.claimed');
      await unverify('stranger');
    });

    it('never claims an entry that has an owner, or one that is locked', async () => {
      const doi = paper([ORCID]);
      const owned = await publishedAs('owner', doi);
      const locked = await ownerless(doi, { locked: true });
      await verify('stranger', ORCID);
      expect(await claims().claim(h.actors.stranger, [owned, locked])).toEqual({
        claimed: [],
        refused: [owned, locked],
      });
      expect(String((await h.entry(owned)).ownerId)).toBe(h.actors.owner.accountId);
      expect((await h.entry(locked)).ownerId).toBeNull();
      await unverify('stranger');
    });

    it('never claims without a verified iD, even when the row names one', async () => {
      const id = await ownerless(paper([ORCID]));
      const _id = new Types.ObjectId(h.actors.stranger.accountId);
      // An iD written into the row, without a signed ORCID login.
      await accounts().updateOne({ _id }, { $set: { orcid: ORCID, identities: [] } });
      await expect(claims().claim(h.actors.stranger, [id])).rejects.toThrow(/Sign in with ORCID/);
      expect((await h.entry(id)).ownerId).toBeNull();
      await unverify('stranger');
    });
  });

  describe('requests to take over an entry', () => {
    it('records one open request for each person and entry', async () => {
      const id = await publishedAs('owner', paper());
      const made = await h
        .as('stranger')
        .post('/account/claims/requests', { entryId: id, message: 'I am the first author.' })
        .expect(201);
      expect(made.body).toMatchObject({
        entry: { id, title: 'A model for examples' },
        state: 'open',
      });
      await h.as('stranger').post('/account/claims/requests', { entryId: id }).expect(409);
      const mine = await h.as('stranger').get('/account/claims/requests').expect(200);
      expect(rows(mine).map((r) => r.entry.id)).toContain(id);
      expect(
        await requests().countDocuments({ state: 'open', entryId: (await h.entry(id))._id }),
      ).toBe(1);
    });

    it('refuses a request for a draft, an unknown entry, your own, or one you can claim', async () => {
      const draft = await draftAs('owner', paper());
      await h.as('stranger').post('/account/claims/requests', { entryId: draft.id }).expect(404);
      await h.as('stranger').post('/account/claims/requests', { entryId: 'nothere' }).expect(404);
      const own = await publishedAs('stranger', paper());
      await h.as('stranger').post('/account/claims/requests', { entryId: own }).expect(409);
      const free = await ownerless(paper([ORCID]));
      await verify('stranger', ORCID);
      await h.as('stranger').post('/account/claims/requests', { entryId: free }).expect(409);
      await unverify('stranger');
      await h.as(null).post('/account/claims/requests', { entryId: own }).expect(401);
      await h.as('ownerToken').post('/account/claims/requests', { entryId: own }).expect(403);
      await h
        .as('stranger')
        .post('/account/claims/requests', { entryId: own, message: 'x'.repeat(1001) })
        .expect(400);
      await h
        .as('stranger')
        .post('/account/claims/requests', { entryId: own, ownerId: 'x' })
        .expect(400);
    });

    it('lets only admins list and decide', async () => {
      const id = await publishedAs('owner', paper());
      const made = await h.as('stranger').post('/account/claims/requests', { entryId: id });
      for (const who of ['owner', 'curator', 'stranger', 'ownerToken'] as ActorName[]) {
        await h.as(who).get('/admin/claim-requests').expect(403);
        await h
          .as(who)
          .patch(`/admin/claim-requests/${made.body.id}`, { state: 'approved' })
          .expect(403);
      }
      await h.as(null).get('/admin/claim-requests').expect(401);
      expect((await requests().findById(made.body.id).lean())?.state).toBe('open');
    });

    it('gives the admin the hints and the current owner', async () => {
      const doi = paper([ORCID]);
      const id = await publishedAs('owner', doi);
      await h.db
        .model(ACCOUNT_MODEL)
        .updateOne({ _id: h.actors.stranger.accountId }, { $set: { displayName: 'Ada Example' } });
      await verify('stranger', ORCID);
      const made = await h.as('stranger').post('/account/claims/requests', { entryId: id });
      const list = await h.as('admin').get('/admin/claim-requests?state=open').expect(200);
      const row = rows(list).find((r) => r.id === rows1(made).id);
      expect(row).toMatchObject({
        state: 'open',
        requester: { id: h.actors.stranger.accountId, name: 'Ada Example', orcid: ORCID },
        entry: {
          id,
          authors: 'Example A, Sample B',
          owner: { id: h.actors.owner.accountId, name: 'Example Person' },
        },
        hints: { nameInAuthors: true, orcidInAuthors: true, orcidIsV1Owner: false },
      });
      await unverify('stranger');
      const again = await h.as('admin').get('/admin/claim-requests').expect(200);
      expect(rows(again).find((r) => r.id === rows1(made).id)).toMatchObject({
        requester: { orcid: null },
        hints: { orcidInAuthors: false },
      });
    });

    it('approving moves the entry through the admin transfer and its trail', async () => {
      const id = await publishedAs('owner', paper());
      const made = await h.as('stranger').post('/account/claims/requests', { entryId: id });
      const res = await h
        .as('admin')
        .patch(`/admin/claim-requests/${made.body.id}`, { state: 'approved' })
        .expect(200);
      expect(res.body).toMatchObject({
        state: 'approved',
        entry: { owner: { id: h.actors.stranger.accountId } },
      });
      expect(String((await h.entry(id)).ownerId)).toBe(h.actors.stranger.accountId);
      const events = await h.events.find({ stream: String((await h.entry(id))._id) }).lean();
      expect(events.at(-1)).toMatchObject({
        action: 'transferred',
        actorRole: 'admin',
        reason: 'Claim request approved',
      });
      await h
        .as('admin')
        .patch(`/admin/claim-requests/${made.body.id}`, { state: 'declined', reason: 'x' })
        .expect(409);
      const mine = await h.as('stranger').get('/account/claims/requests').expect(200);
      expect(rows(mine).find((r) => r.id === rows1(made).id)?.state).toBe('approved');
    });

    it('declining needs a reason, which the person sees, and leaves the owner', async () => {
      const id = await publishedAs('owner', paper());
      const made = await h.as('stranger').post('/account/claims/requests', { entryId: id });
      const path = `/admin/claim-requests/${made.body.id}`;
      await h.as('admin').patch(path, { state: 'declined' }).expect(400);
      await h.as('admin').patch(path, { state: 'declined', reason: '  ' }).expect(400);
      const reason = 'The author list does not name you.';
      const res = await h.as('admin').patch(path, { state: 'declined', reason }).expect(200);
      expect(res.body).toMatchObject({ state: 'declined', reason });
      expect(String((await h.entry(id)).ownerId)).toBe(h.actors.owner.accountId);
      const mine = await h.as('stranger').get('/account/claims/requests').expect(200);
      expect(rows(mine).find((r) => r.id === rows1(made).id)).toMatchObject({
        state: 'declined',
        reason,
      });
      // A new request may follow a declined one.
      await h.as('stranger').post('/account/claims/requests', { entryId: id }).expect(201);
    });

    it('keeps the request open when the transfer fails', async () => {
      const id = await publishedAs('owner', paper());
      const made = await h.as('stranger').post('/account/claims/requests', { entryId: id });
      await h.entries.updateOne({ shortid: id }, { $set: { purgedAt: new Date() } });
      await h
        .as('admin')
        .patch(`/admin/claim-requests/${made.body.id}`, { state: 'approved' })
        .expect(410);
      expect((await requests().findById(made.body.id).lean())?.state).toBe('open');
    });
  });
});
