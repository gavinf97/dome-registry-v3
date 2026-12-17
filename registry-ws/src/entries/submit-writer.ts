import { Injectable } from '@nestjs/common';
import type { Entry, Revision } from '../models';
import type { Actor } from '../permissions/permissions';
import { computeScore } from '../scoring/score';
import type { WorkingCopyDto } from './dto/views';
import type { RevInput, SubmitInput } from './entry-writer';
import { JournalSync } from './journal-sync';
import { clean } from './text';
import { EDITABLE, idOf, WriterTools } from './writer-tools';

/** Sending a working copy to review, taking it back and discarding it. */
@Injectable()
export class SubmitWriter {
  constructor(
    private readonly tools: WriterTools,
    private readonly sync: JournalSync,
  ) {}

  async submit(actor: Actor, shortid: string, input: SubmitInput): Promise<WorkingCopyDto> {
    let entry = await this.tools.access.require(actor, shortid, 'entry.submit');
    let working = await this.tools.workingAt(entry, input.rev, EDITABLE);
    if (working.state !== 'draft') {
      // The reviewers' decision stays as it was. The new submission is a copy.
      working = this.tools.copy(working, { state: 'draft', createdBy: idOf(actor) });
    }
    const note = input.changeNote === undefined ? working.changeNote : clean(input.changeNote);
    const checked = await this.sync.check(entry, { ...working, changeNote: note });
    entry = checked.entry;
    this.tools.requireNoProblems(
      this.tools.views.problems(entry, checked.revision),
      'Fix the points listed before you send this entry.',
    );
    // First, so that a crash cannot leave a submitted entry that its curators cannot see.
    const sentAt = await this.tools.store.markSent(entry._id);
    // Reviewers see other entries for the paper, also ones the sender may not see. Decision 0009.
    const duplicates = {
      possibleDuplicateOf: await this.tools.store.possibleDuplicates(entry),
      submitterIsAuthor: input.submitterIsAuthor === true,
    };
    const submitted = await this.markSubmitted(entry, checked.revision, duplicates);
    entry = { ...submitted.entry, sentAt };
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
    await this.tools.tellReviewers(switched, 'taken-back', draft);
    return this.tools.workingView(switched, draft, actor);
  }

  async discard(actor: Actor, shortid: string, input: RevInput): Promise<void> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.deleteDraft');
    const working = await this.tools.workingAt(entry, input.rev, EDITABLE);
    const cleared = await this.drop(entry, working);
    if (!cleared) throw await this.tools.conflict(shortid);
    await this.tools.record(actor, 'entry.deleteDraft', cleared, 'discarded', {
      revisionId: working._id,
    });
  }

  /** Takes a working copy off its entry. Null when somebody changed either one meanwhile. */
  async drop(entry: Entry, working: Revision): Promise<Entry | null> {
    const frozen = await this.tools.store.casRevision(working, EDITABLE, {});
    if (!frozen) return null;
    const cleared = await this.tools.store.casEntry(entry, { workingRevisionId: null }, [
      'assignedTo',
    ]);
    if (!cleared) return null;
    await this.tools.store.supersede(working._id);
    await this.tools.store.forgetDrafts(entry._id);
    return cleared;
  }

  private async markSubmitted(
    entry: Entry,
    revision: Revision,
    duplicates: Pick<Revision, 'possibleDuplicateOf' | 'submitterIsAuthor'>,
  ): Promise<{ entry: Entry; revision: Revision }> {
    const now = new Date();
    const submission = {
      ...duplicates,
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
    const submitted = await this.tools.store.casRevision(revision, ['draft'], submission, [
      'decidedBy',
      'decidedAt',
    ]);
    if (!submitted) throw await this.tools.conflict(entry.shortid);
    await this.tools.store.touch(entry, now);
    return { entry, revision: submitted };
  }
}
