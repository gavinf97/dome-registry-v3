import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import type { Entry, Publication, Revision } from '../models';
import { Actor, can } from '../permissions/permissions';
import { SCHEMA_VERSION } from '../schema-document/to-schema-document';
import { emptyContent } from '../scoring/fields';
import { computeScore } from '../scoring/score';
import { AnswerContext, AppliedAnswers, applyAnswers } from './answers';
import { changedPaths } from './compare';
import type { AnswerInputDto } from './dto/inputs';
import type { WorkingCopyDto } from './dto/views';
import { notFound } from './entry-access';
import type { CreateInput, RevInput, SaveInput, SubmitInput } from './entry-writer';
import { Assignment, JournalAssigner } from './journal-assigner';
import { mergePublication, mergeResolved } from './publication-input';
import { newShortId } from './short-id';
import { clean, fullContent, fullPublication } from './text';
import { idOf, WriterTools } from './writer-tools';

const EDITABLE: Revision['state'][] = ['draft', 'changes_requested', 'rejected'];

interface Edit {
  publication: Publication;
  content: Revision['content'];
  provenance: Revision['provenance'];
  changeNote: string;
  changed: string[];
}

/** Everything an owner does before review. */
@Injectable()
export class DraftWriter {
  constructor(
    private readonly tools: WriterTools,
    private readonly journals: JournalAssigner,
  ) {}

  async create(actor: Actor, input: CreateInput): Promise<WorkingCopyDto> {
    const own = { ownerId: actor.accountId, journalId: null, locked: false };
    if (!can(actor, 'entry.edit', own))
      throw new ForbiddenException('This account cannot create entries.');
    const { publication, assignment } = await this.startingPoint(input);
    const now = new Date();
    const entryId = new Types.ObjectId();
    const content = emptyContent();
    const revision: Revision = {
      _id: new Types.ObjectId(),
      entryId,
      state: 'draft',
      schemaVersion: SCHEMA_VERSION,
      publication,
      content,
      provenance: {},
      score: computeScore(content),
      changeNote: '',
      createdBy: idOf(actor),
      createdAt: now,
      updatedAt: now,
      rev: 1,
    };
    await this.tools.store.insertRevision(revision);
    const entry = await this.insertEntry({
      _id: entryId,
      shortid: newShortId(),
      uuid: randomUUID(),
      ownerId: idOf(actor),
      journalId: assignment.journalId,
      journalSource: assignment.journalSource,
      publishedRevisionId: null,
      workingRevisionId: revision._id,
      publishedVersions: 0,
      locked: false,
      isAiGenerated: false,
      normalised: assignment.normalised,
      rev: 0,
      createdAt: now,
      updatedAt: now,
    });
    await this.tools.record(actor, 'entry.edit', entry, 'created', {
      revisionId: revision._id,
      changedFields: changedPaths(null, revision),
      scoreAfter: 0,
      isPublic: true,
    });
    return this.tools.workingView(entry, revision, actor);
  }

  async openWorking(actor: Actor, shortid: string, input: RevInput): Promise<WorkingCopyDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.edit');
    if (entry.workingRevisionId) {
      const open = await this.tools.workingAt(entry, input.rev, ['submitted', ...EDITABLE]);
      return this.tools.workingView(entry, open, actor);
    }
    const base = await this.publishedAt(entry, input.rev);
    return this.open(actor, entry, base, this.unchanged(base));
  }

  async save(actor: Actor, shortid: string, input: SaveInput): Promise<WorkingCopyDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.edit');
    const base = entry.workingRevisionId
      ? await this.editable(entry, input.rev)
      : await this.publishedAt(entry, input.rev);
    const edit = await this.edit(actor, entry, base, input);
    if (!edit.changed.length) return this.tools.workingView(entry, base, actor);
    if (!entry.workingRevisionId || base.state !== 'draft')
      return this.open(actor, entry, base, edit);
    return this.saveInPlace(actor, entry, base, edit);
  }

  async submit(actor: Actor, shortid: string, input: SubmitInput): Promise<WorkingCopyDto> {
    let entry = await this.tools.access.require(actor, shortid, 'entry.submit');
    let working = await this.tools.workingAt(entry, input.rev, EDITABLE);
    if (working.state !== 'draft') {
      // The reviewers' decision stays as it was. The new submission is a copy.
      working = this.tools.copy(working, { state: 'draft', createdBy: idOf(actor) });
    }
    const note = input.changeNote === undefined ? working.changeNote : clean(input.changeNote);
    const checked = await this.checkJournal(entry, { ...working, changeNote: note });
    entry = checked.entry;
    this.tools.requireNoProblems(
      this.tools.views.problems(entry, checked.revision),
      'This entry is not ready to send. Fix the points listed and try again.',
    );
    const submitted = await this.markSubmitted(entry, checked.revision);
    entry = submitted.entry;
    await this.tools.record(actor, 'entry.submit', entry, 'submitted', {
      revisionId: submitted.revision._id,
      scoreAfter: submitted.revision.score.total,
    });
    await this.tools.confirmToOwner(entry, 'submission-received', submitted.revision);
    await this.tools.tellReviewers(entry, 'new-submission', submitted.revision);
    return this.tools.workingView(entry, submitted.revision, actor);
  }

  async unsubmit(actor: Actor, shortid: string, input: RevInput): Promise<WorkingCopyDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.submit');
    const submitted = await this.tools.workingAt(entry, input.rev, ['submitted']);
    const draft = this.tools.copy(submitted, { state: 'draft' });
    delete draft.submittedAt;
    const switched = await this.tools.switchWorking(entry, draft);
    await this.tools.store.supersede(submitted._id);
    await this.tools.record(actor, 'entry.submit', switched, 'unsubmitted', {
      revisionId: draft._id,
    });
    return this.tools.workingView(switched, draft, actor);
  }

  async discard(actor: Actor, shortid: string, input: RevInput): Promise<void> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.deleteDraft');
    const working = await this.tools.workingAt(entry, input.rev, EDITABLE);
    const frozen = await this.tools.store.casRevision(working, EDITABLE, {});
    const cleared =
      frozen &&
      (await this.tools.store.casEntry(entry, { workingRevisionId: null }, ['assignedTo']));
    if (!cleared) throw await this.tools.conflict(shortid);
    await this.tools.store.supersede(working._id);
    await this.tools.record(actor, 'entry.deleteDraft', cleared, 'discarded', {
      revisionId: working._id,
    });
  }

  private async startingPoint(
    input: CreateInput,
  ): Promise<{ publication: Publication; assignment: Assignment }> {
    const identifier = input.identifier?.trim();
    if (identifier) {
      const found = await this.journals.lookup(identifier);
      if (!found)
        throw new UnprocessableEntityException({
          statusCode: 422,
          message:
            'We found no paper for this identifier. Check it, or enter the details yourself.',
          problems: [{ path: 'identifier', message: 'No paper was found.' }],
        });
      const assignment = await this.journals.fromResolved(found);
      const publication = mergeResolved(fullPublication(found.publication), input.publication);
      return { publication: { ...publication, journal: assignment.journalName }, assignment };
    }
    const typed = mergePublication(fullPublication({}), input.publication, (p) =>
      this.journals.normalise(p),
    );
    const assignment = await this.journals.fromTyped(typed);
    return { publication: { ...typed, journal: assignment.journalName }, assignment };
  }

  private async insertEntry(entry: Entry): Promise<Entry> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = attempt === 0 ? entry : { ...entry, shortid: newShortId() };
      if (await this.tools.store.insertEntry(candidate)) return candidate;
    }
    throw new ServiceUnavailableException('The entry could not be created. Please try again.');
  }

  private async publishedAt(entry: Entry, rev: number): Promise<Revision> {
    if (!entry.publishedRevisionId) throw notFound();
    if (rev !== entry.publishedVersions) throw await this.tools.conflict(entry.shortid);
    return this.tools.published(entry);
  }

  private async editable(entry: Entry, rev: number): Promise<Revision> {
    const working = await this.tools.store.findRevision(entry.workingRevisionId);
    if (working?.state === 'submitted')
      throw await this.tools.conflict(
        entry.shortid,
        'This entry is with the reviewers. Take it back before you change it.',
      );
    return this.tools.workingAt(entry, rev, EDITABLE);
  }

  private unchanged(base: Revision): Edit {
    return {
      publication: fullPublication(base.publication),
      content: fullContent(base.content),
      provenance: base.provenance ?? {},
      changeNote: '',
      changed: [],
    };
  }

  private async edit(actor: Actor, entry: Entry, base: Revision, input: SaveInput): Promise<Edit> {
    const before = this.unchanged(base);
    const answers = await this.answers(actor, entry, before, input.answers ?? []);
    const publication = mergePublication(before.publication, input.publication, (p) =>
      this.journals.normalise(p),
    );
    const isNewCopy = !entry.workingRevisionId;
    const oldNote = isNewCopy ? '' : base.changeNote;
    const changeNote = input.changeNote === undefined ? oldNote : clean(input.changeNote);
    const changed = [
      ...changedPaths(
        { publication: before.publication, content: {} },
        { publication, content: {} },
      ),
      ...answers.changed,
      ...(changeNote === oldNote ? [] : ['changeNote']),
    ];
    return {
      publication,
      content: answers.content,
      provenance: answers.provenance,
      changeNote,
      changed,
    };
  }

  private async answers(
    actor: Actor,
    entry: Entry,
    before: Edit,
    answers: AnswerInputDto[],
  ): Promise<AppliedAnswers> {
    const runIds = [...new Set(answers.flatMap((a) => (a.runId ? [a.runId] : [])))];
    const context: AnswerContext = {
      actorId: idOf(actor),
      editor: this.editor(actor, entry),
      runs: await this.tools.store.runsOf(idOf(actor), entry._id, runIds),
      now: new Date(),
    };
    const applied = applyAnswers(before, answers, context);
    this.tools.requireNoProblems(applied.problems, 'Some answers could not be saved.');
    return applied;
  }

  private editor(actor: Actor, entry: Entry): AnswerContext['editor'] {
    if (actor.viaToken) return 'token';
    return entry.ownerId?.equals(idOf(actor)) ? 'owner' : 'curator';
  }

  /** Makes a new draft from a published, returned or rejected revision. */
  private async open(
    actor: Actor,
    entry: Entry,
    base: Revision,
    edit: Edit,
  ): Promise<WorkingCopyDto> {
    const isFirst = !entry.workingRevisionId;
    const draft = this.tools.copy(base, {
      ...this.fields(edit),
      state: 'draft',
      createdBy: idOf(actor),
      rev: isFirst ? entry.publishedVersions + 1 : base.rev + 1,
    });
    delete draft.submittedAt;
    const assigned = await this.assignJournal(entry, draft);
    const switched = await this.tools.switchWorking(entry, assigned.revision);
    const updated = await this.applyToEntry(switched, assigned);
    if (!isFirst) await this.tools.store.supersede(base._id);
    await this.recordEdit(actor, updated, base, assigned.revision, {
      action: isFirst ? 'opened' : 'saved',
      changed: edit.changed,
    });
    return this.tools.workingView(updated, assigned.revision, actor);
  }

  private async saveInPlace(
    actor: Actor,
    entry: Entry,
    base: Revision,
    edit: Edit,
  ): Promise<WorkingCopyDto> {
    const next = { ...base, ...this.fields(edit), updatedAt: new Date() };
    const assigned = await this.assignJournal(entry, next);
    const saved = await this.tools.store.casRevision(base, ['draft'], {
      ...this.fields(edit),
      publication: assigned.revision.publication,
      score: computeScore(edit.content),
      updatedAt: next.updatedAt,
    });
    const now = saved && (await this.tools.store.findEntry(entry.shortid));
    if (!saved || !now?.workingRevisionId?.equals(base._id))
      throw await this.tools.conflict(entry.shortid);
    const updated = await this.applyToEntry(now, { ...assigned, revision: saved });
    await this.tools.store.touch(updated, saved.updatedAt);
    await this.recordEdit(actor, updated, base, saved, { action: 'saved', changed: edit.changed });
    return this.tools.workingView(updated, saved, actor);
  }

  private fields({ publication, content, provenance, changeNote }: Edit): Omit<Edit, 'changed'> {
    return { publication, content, provenance, changeNote };
  }

  /**
   * Before the first publication the journal follows the identifiers. A lookup fault does not lose
   * a save: the journal is checked again when the entry is sent.
   */
  private async assignJournal(
    entry: Entry,
    revision: Revision,
    mustSucceed = false,
  ): Promise<{ revision: Revision; assignment: Assignment | null }> {
    if (entry.publishedRevisionId) return { revision, assignment: null };
    try {
      const known = entry.normalised ?? {};
      const assignment = await this.journals.reassign(entry, revision.publication, known);
      if (!assignment) return { revision, assignment };
      const publication = { ...revision.publication, journal: assignment.journalName };
      return { revision: { ...revision, publication }, assignment };
    } catch (err) {
      if (mustSucceed || !(err instanceof ServiceUnavailableException)) throw err;
      return { revision, assignment: null };
    }
  }

  private async applyToEntry(
    entry: Entry,
    { revision, assignment }: { revision: Revision; assignment: Assignment | null },
  ): Promise<Entry> {
    if (entry.publishedRevisionId) return entry;
    const isAiGenerated = this.tools.aiMark(entry, revision);
    if (!assignment && isAiGenerated === entry.isAiGenerated) return entry;
    const journal = assignment && {
      journalId: assignment.journalId,
      journalSource: assignment.journalSource,
      normalised: assignment.normalised,
    };
    const updated = await this.tools.store.casEntry(entry, { ...journal, isAiGenerated });
    // The text is saved. The journal is checked again on submit, and the AI mark on publication.
    return updated ?? entry;
  }

  /** The journal decides who reviews, so it must be known before the entry is sent. */
  private async checkJournal(
    entry: Entry,
    revision: Revision,
  ): Promise<{ entry: Entry; revision: Revision }> {
    const assigned = await this.assignJournal(entry, revision, true);
    if (!assigned.assignment) return { entry, revision: assigned.revision };
    const updated = await this.applyToEntry(entry, assigned);
    if (updated === entry) throw await this.tools.conflict(entry.shortid);
    return { entry: updated, revision: assigned.revision };
  }

  private async markSubmitted(
    entry: Entry,
    revision: Revision,
  ): Promise<{ entry: Entry; revision: Revision }> {
    const now = new Date();
    const submission = {
      state: 'submitted' as const,
      changeNote: revision.changeNote,
      publication: revision.publication,
      score: computeScore(revision.content),
      submittedAt: now,
      updatedAt: now,
    };
    if (!entry.workingRevisionId?.equals(revision._id)) {
      const next = { ...revision, ...submission };
      const previous = entry.workingRevisionId;
      const switched = await this.tools.switchWorking(entry, next);
      if (previous) await this.tools.store.supersede(previous);
      return { entry: switched, revision: next };
    }
    const submitted = await this.tools.store.casRevision(revision, ['draft'], submission);
    if (!submitted) throw await this.tools.conflict(entry.shortid);
    await this.tools.store.touch(entry, now);
    return { entry, revision: submitted };
  }

  private recordEdit(
    actor: Actor,
    entry: Entry,
    before: Revision,
    after: Revision,
    { action, changed }: { action: string; changed: string[] },
  ): Promise<void> {
    return this.tools.record(actor, 'entry.edit', entry, action, {
      revisionId: after._id,
      changedFields: changed,
      scoreBefore: computeScore(before.content).total,
      scoreAfter: after.score.total,
    });
  }
}
