import { ConflictException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { fullDetails } from '../details/read';
import type { Entry, Revision } from '../models';
import type { Action, Actor } from '../permissions/permissions';
import { applyAnswers } from './answers';
import { applyDetails } from './detail-changes';
import { ChangeContext } from './draft-rules';
import { changedPaths } from './compare';
import type { EntryDetailDto, WorkingCopyDto } from './dto/views';
import { notFound } from './entry-access';
import type { CorrectInput, MessageInput, PublishInput, VersionInput } from './entry-writer';
import { JournalAssigner } from './journal-assigner';
import { mergePublication } from './publication-input';
import { Publisher } from './publisher';
import { clean, fullContent, storedPublication } from './text';
import { idOf, WriterTools } from './writer-tools';

/** The decisions of curators and admins. */
@Injectable()
export class ReviewWriter {
  constructor(
    private readonly tools: WriterTools,
    private readonly publisher: Publisher,
    private readonly journals: JournalAssigner,
  ) {}

  async publish(actor: Actor, shortid: string, input: PublishInput): Promise<EntryDetailDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.approve');
    const working = await this.tools.workingAt(entry, input.rev, ['submitted']);
    this.tools.requireNoProblems(
      this.tools.views.problems(entry, working),
      'Fix the points listed before you publish this entry.',
    );
    const previous = await this.tools.store.findRevision(entry.publishedRevisionId);
    const draft = this.tools.copy(working, { decidedBy: idOf(actor), decidedAt: new Date() });
    const done = await this.publisher.publish(entry, draft, previous, { workingRevisionId: null });
    await this.tools.store.supersede(working._id);
    await this.recordVersion(actor, 'entry.approve', 'published', entry, done.revision, previous);
    if (input.note?.trim())
      await this.tools.store.addMessage(entry._id, idOf(actor), clean(input.note));
    await this.tools.tellOwner(done.entry, 'approved', done.revision, actor);
    return this.tools.detailView(done.entry, actor);
  }

  returnToDraft(actor: Actor, shortid: string, input: MessageInput): Promise<WorkingCopyDto> {
    return this.decide(actor, shortid, input, {
      permission: 'entry.return',
      state: 'draft',
      action: 'returned',
      template: 'returned',
    });
  }

  reject(actor: Actor, shortid: string, input: MessageInput): Promise<WorkingCopyDto> {
    return this.decide(actor, shortid, input, {
      permission: 'entry.reject',
      state: 'rejected',
      action: 'rejected',
      template: 'rejected',
    });
  }

  async restoreVersion(
    actor: Actor,
    shortid: string,
    input: VersionInput,
  ): Promise<WorkingCopyDto> {
    const entry = await this.tools.access.require(actor, shortid, 'version.restore');
    const old = await this.tools.store.findVersion(entry, input.version);
    if (!old) throw notFound();
    if (old.hidden) throw new ConflictException('Show this hidden version again first.');
    if (entry.workingRevisionId)
      throw new ConflictException('Finish or discard the new version already in progress first.');
    const now = new Date();
    const restored = this.tools.copy(old, {
      state: 'submitted',
      createdBy: idOf(actor),
      changeNote: `Restored version ${input.version}. ${clean(input.reason)}`,
      submittedAt: now,
      rev: entry.publishedVersions + 1,
    });
    const switched = await this.tools.switchWorking(entry, restored);
    await this.tools.record(actor, 'version.restore', switched, 'version-restored', {
      revisionId: restored._id,
      reason: clean(input.reason),
      detail: { version: input.version },
    });
    return this.tools.workingView(switched, restored, actor);
  }

  async correct(
    actor: Actor,
    shortid: string,
    input: CorrectInput,
  ): Promise<WorkingCopyDto | EntryDetailDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.correct');
    const working = await this.tools.store.findRevision(entry.workingRevisionId);
    if (working?.state === 'submitted') return this.correctSubmitted(actor, entry, input);
    if (!entry.publishedRevisionId || input.rev !== entry.publishedVersions)
      throw await this.tools.conflict(shortid);
    const previous = await this.tools.published(entry);
    const corrected = this.corrected(actor, previous, input);
    const draft = this.tools.copy(previous, {
      ...corrected,
      createdBy: idOf(actor),
      decidedBy: idOf(actor),
      decidedAt: new Date(),
      changeNote: clean(input.reason),
    });
    this.tools.requireNoProblems(
      this.tools.views.problems(entry, draft),
      'Fix the points listed before you publish this correction.',
    );
    const done = await this.publisher.publish(entry, draft, previous);
    await this.recordVersion(
      actor,
      'entry.correct',
      'corrected',
      entry,
      done.revision,
      previous,
      clean(input.reason),
    );
    await this.tools.tellOwner(done.entry, 'corrected', done.revision, actor);
    return this.tools.detailView(done.entry, actor);
  }

  private async correctSubmitted(
    actor: Actor,
    entry: Entry,
    input: CorrectInput,
  ): Promise<WorkingCopyDto> {
    const before = await this.tools.workingAt(entry, input.rev, ['submitted']);
    const corrected = this.corrected(actor, before, input);
    const after = this.tools.copy(before, corrected);
    const moved = entry.publishedRevisionId
      ? null
      : await this.journals.reassign(entry, after.publication, entry.normalised ?? {});
    if (moved) after.publication.journal = moved.journalName;
    await this.tools.store.insertRevision(after);
    const switched = await this.tools.store.casEntry(entry, {
      workingRevisionId: after._id,
      updatedAt: after.updatedAt,
      ...(moved && {
        journalId: moved.journalId,
        journalSource: moved.journalSource,
        normalised: moved.normalised,
      }),
    });
    if (!switched) throw await this.tools.conflict(entry.shortid);
    await this.tools.store.supersede(before._id);
    await this.tools.record(actor, 'entry.correct', entry, 'corrected', {
      revisionId: after._id,
      reason: clean(input.reason),
      changedFields: changedPaths(before, after),
      scoreBefore: before.score.total,
      scoreAfter: after.score.total,
    });
    await this.tools.tellOwner(switched, 'corrected', after, actor);
    return this.tools.workingView(switched, after, actor);
  }

  /** The named fields, marked as a curator's work. */
  private corrected(
    actor: Actor,
    base: Revision,
    input: CorrectInput,
  ): Pick<Revision, 'publication' | 'content' | 'details' | 'provenance'> {
    const before = {
      publication: storedPublication(base.publication),
      content: fullContent(base.content),
      details: fullDetails(base.details),
    };
    const context: ChangeContext = {
      actorId: idOf(actor),
      editor: 'curator',
      runs: new Map(),
      now: new Date(),
      proofKey: '',
    };
    const answers = applyAnswers(
      { content: before.content, provenance: base.provenance ?? {} },
      (input.answers ?? []).map(({ path, value }) => ({ path, value })),
      context,
    );
    const { details, provenance } = applyDetails(
      { details: before.details, provenance: answers.provenance },
      (input.details ?? []).map(({ path, key, value }) => ({ path, key, value })),
      context,
    );
    const publication = mergePublication(before.publication, input.publication, (p) =>
      this.journals.normalise(p),
    );
    if (!changedPaths(before, { publication, content: answers.content, details }).length)
      throw new UnprocessableEntityException({
        statusCode: 422,
        message: 'Nothing was changed.',
        problems: [],
      });
    return { publication, content: answers.content, details, provenance };
  }

  private async decide(
    actor: Actor,
    shortid: string,
    input: MessageInput,
    decision: {
      permission: Action;
      state: 'draft' | 'rejected';
      action: string;
      template: 'returned' | 'rejected';
    },
  ): Promise<WorkingCopyDto> {
    const entry = await this.tools.access.require(actor, shortid, decision.permission);
    const submitted = await this.tools.workingAt(entry, input.rev, ['submitted']);
    const message = clean(input.message);
    const decidedAt = new Date();
    const decided = this.tools.copy(submitted, {
      state: decision.state,
      decidedBy: idOf(actor),
      decidedAt,
    });
    if (decision.state === 'draft') delete decided.submittedAt;
    const switched = await this.tools.switchWorking(entry, decided);
    await this.tools.store.supersede(submitted._id);
    // The same time as the decision, which is how the author's page finds the message.
    await this.tools.store.addMessage(entry._id, idOf(actor), message, decidedAt);
    await this.tools.record(actor, decision.permission, switched, decision.action, {
      revisionId: decided._id,
      reason: message,
    });
    await this.tools.tellOwner(switched, decision.template, decided, actor);
    return this.tools.workingView(switched, decided, actor);
  }

  /** `entry` is the state before the change, because the role came from that state. */
  private recordVersion(
    actor: Actor,
    permission: Action,
    action: string,
    entry: Entry,
    revision: Revision,
    previous: Revision | null,
    reason?: string,
  ): Promise<void> {
    return this.tools.record(actor, permission, entry, action, {
      revisionId: revision._id,
      changedFields: changedPaths(previous, revision),
      scoreBefore: previous?.score.total,
      scoreAfter: revision.score.total,
      reason,
      detail: { version: revision.versionNumber },
      isPublic: true,
    });
  }
}
