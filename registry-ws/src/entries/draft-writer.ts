import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import {
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { fullDetails } from '../details/read';
import type { Details } from '../details/types';
import type { Entry, Publication, Revision } from '../models';
import { Actor, can } from '../permissions/permissions';
import { SCHEMA_VERSION } from '../schema-document/to-schema-document';
import { emptyContent } from '../scoring/fields';
import { computeScore } from '../scoring/score';
import { AppliedAnswers, applyAnswers } from './answers';
import { changedPaths } from './compare';
import { AppliedDetails, applyDetails } from './detail-changes';
import { ChangeContext } from './draft-rules';
import type { WorkingCopyDto } from './dto/views';
import { notFound } from './entry-access';
import type { CreateInput, RevInput, SaveInput } from './entry-writer';
import { Assignment, JournalAssigner } from './journal-assigner';
import { JournalSync } from './journal-sync';
import { mergePublication, mergeResolved } from './publication-input';
import { newShortId } from './short-id';
import { clean, fullContent, fullPublication, storedPublication, withAuthorOrcids } from './text';
import { EDITABLE, idOf, WriterTools } from './writer-tools';

interface Edit {
  publication: Publication;
  content: Revision['content'];
  details: Details;
  provenance: Revision['provenance'];
  changeNote: string;
  changed: string[];
}

/** Starting and saving an entry. */
@Injectable()
export class DraftWriter {
  constructor(
    private readonly tools: WriterTools,
    private readonly journals: JournalAssigner,
    private readonly sync: JournalSync,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(actor: Actor, input: CreateInput): Promise<WorkingCopyDto> {
    const own = { ownerId: actor.accountId, journalId: null, locked: false, sent: false };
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
      details: {},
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
            'We found no paper for this identifier, so check it or enter the details yourself.',
          problems: [{ path: 'identifier', message: 'No paper was found.' }],
        });
      const assignment = await this.journals.fromResolved(found);
      const publication = mergeResolved(storedPublication(found.publication), input.publication);
      return { publication: { ...publication, journal: assignment.journalName }, assignment };
    }
    const typed = mergePublication(fullPublication({}), input.publication, (p) =>
      this.journals.normalise(p),
    );
    const assignment = await this.journals.fromTyped(typed);
    const publication = { ...typed, journal: assignment.journalName };
    return {
      publication: withAuthorOrcids(publication, assignment.authorOrcids ?? []),
      assignment,
    };
  }

  private async insertEntry(entry: Entry): Promise<Entry> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = attempt === 0 ? entry : { ...entry, shortid: newShortId() };
      if (await this.tools.store.insertEntry(candidate)) return candidate;
    }
    throw new ServiceUnavailableException('The entry could not be created, please try again.');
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
        'Take this entry back from the reviewers before you change it.',
      );
    return this.tools.workingAt(entry, rev, EDITABLE);
  }

  private unchanged(base: Revision): Edit {
    return {
      publication: storedPublication(base.publication),
      content: fullContent(base.content),
      details: fullDetails(base.details),
      provenance: base.provenance ?? {},
      changeNote: '',
      changed: [],
    };
  }

  private async edit(actor: Actor, entry: Entry, base: Revision, input: SaveInput): Promise<Edit> {
    const before = this.unchanged(base);
    const { answers, details } = await this.values(actor, entry, before, input);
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
      ...details.changed,
      ...(changeNote === oldNote ? [] : ['changeNote']),
    ];
    return {
      publication,
      content: answers.content,
      details: details.details,
      provenance: details.provenance,
      changeNote,
      changed,
    };
  }

  private async values(
    actor: Actor,
    entry: Entry,
    before: Edit,
    input: SaveInput,
  ): Promise<{ answers: AppliedAnswers; details: AppliedDetails }> {
    const origins = [...(input.answers ?? []), ...(input.details ?? [])];
    const runIds = [...new Set(origins.flatMap((o) => (o.runId ? [o.runId] : [])))];
    const context: ChangeContext = {
      actorId: idOf(actor),
      editor: this.editor(actor, entry),
      runs: await this.tools.store.runsOf(idOf(actor), entry._id, runIds),
      now: new Date(),
      proofKey: this.config.signingKey,
    };
    const answers = applyAnswers(before, input.answers ?? [], context);
    const details = applyDetails(
      { details: before.details, provenance: answers.provenance },
      input.details ?? [],
      context,
    );
    this.tools.requireNoProblems(
      [...answers.problems, ...details.problems],
      'Some answers could not be saved.',
    );
    return { answers, details };
  }

  private editor(actor: Actor, entry: Entry): ChangeContext['editor'] {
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
      // An old row that came back to its owner keeps its message until it is sent again.
      ...(base.state === 'changes_requested' && {
        decidedBy: base.decidedBy,
        decidedAt: base.decidedAt,
      }),
    });
    delete draft.submittedAt;
    const assigned = await this.sync.assign(entry, draft);
    const switched = await this.tools.switchWorking(entry, assigned.revision);
    const updated = await this.sync.applyToEntry(switched, assigned);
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
    const assigned = await this.sync.assign(entry, next);
    const saved = await this.tools.store.casRevision(base, ['draft'], {
      ...this.fields(edit),
      publication: assigned.revision.publication,
      score: computeScore(edit.content),
      updatedAt: next.updatedAt,
    });
    const now = saved && (await this.tools.store.findEntry(entry.shortid));
    if (!saved || !now?.workingRevisionId?.equals(base._id))
      throw await this.tools.conflict(entry.shortid);
    const updated = await this.sync.applyToEntry(now, { ...assigned, revision: saved });
    await this.tools.store.touch(updated, saved.updatedAt);
    await this.recordEdit(actor, updated, base, saved, { action: 'saved', changed: edit.changed });
    return this.tools.workingView(updated, saved, actor);
  }

  private fields(edit: Edit): Omit<Edit, 'changed'> {
    const { publication, content, details, provenance, changeNote } = edit;
    return { publication, content, details, provenance, changeNote };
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
