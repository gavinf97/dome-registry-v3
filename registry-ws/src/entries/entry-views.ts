import { Injectable } from '@nestjs/common';
import { currentDetails } from '../details/definition';
import { fullDetails } from '../details/read';
import type { AnswerProvenance, Entry, Note, Revision } from '../models';
import { Actor, can } from '../permissions/permissions';
import { SchemaValidator } from '../schema-document/schema-validator';
import { needsAcceptance, Problem, submissionProblems } from '../schema-document/submission-rules';
import { toSchemaDocument } from '../schema-document/to-schema-document';
import { computeScore } from '../scoring/score';
import { JournalDirectory, People } from '../seams';
import { authorshipOf } from './authorship';
import type { Authorship } from './authorship';
import { factsOf, permissionsOn } from './entry-access';
import { EntryStore, VersionRow } from './entry-store';
import type {
  AnswerDto,
  DuplicateDto,
  EntryDetailDto,
  EntrySummaryDto,
  JournalRefDto,
  MessageDto,
  PersonDto,
  PublicStatus,
  ScoreDto,
  VersionSummaryDto,
  WorkingCopyDto,
} from './dto/views';
import { fullContent, fullPublication } from './text';

export function answerView(p: AnswerProvenance): AnswerDto {
  const { source, model, host, promptVersion, quote, page, quoteVerified, edited } = p;
  return {
    source,
    accepted: !needsAcceptance(p),
    model,
    host,
    promptVersion,
    quote,
    page,
    quoteVerified,
    edited,
  };
}

const answersView = (provenance: Record<string, AnswerProvenance>): Record<string, AnswerDto> =>
  Object.fromEntries(Object.entries(provenance ?? {}).map(([k, p]) => [k, answerView(p)]));

export const detailsView = (
  revision: Pick<Revision, 'details'>,
): Pick<EntryDetailDto, 'details' | 'detailsVersion'> => ({
  details: fullDetails(revision.details),
  detailsVersion: currentDetails().schema.version,
});

/** Where the entry stands. A published entry stays published while a new version is in progress. */
export function statusOf(entry: Entry, working: Pick<Revision, 'state'> | null): PublicStatus {
  if (entry.withdrawn) return 'withdrawn';
  if (entry.publishedRevisionId) return 'published';
  return working && working.state !== 'superseded' ? working.state : 'draft';
}

export interface SummarySource {
  entry: Pick<Entry, 'shortid' | 'isAiGenerated' | 'publishedVersions'>;
  revision: Pick<Revision, 'publication' | 'publishedAt' | 'versionNumber' | 'updatedAt'>;
  score: ScoreDto;
  authorship: Authorship;
}

export function summaryView(source: SummarySource, journalRef?: JournalRefDto): EntrySummaryDto {
  const { entry, revision, score, authorship } = source;
  const { title, authors, journal, year, doi } = fullPublication(revision.publication);
  return {
    id: entry.shortid,
    title,
    authors,
    journal,
    journalRef,
    year,
    doi,
    score,
    isAiGenerated: entry.isAiGenerated ?? null,
    authorship,
    publishedAt: revision.publishedAt ?? null,
    updatedAt: revision.updatedAt,
    version: revision.versionNumber ?? entry.publishedVersions,
  };
}

/** Builds every answer that leaves the API. A stored document is never returned as it is. */
@Injectable()
export class EntryViews {
  constructor(
    private readonly store: EntryStore,
    private readonly people: People,
    private readonly journals: JournalDirectory,
    private readonly schema: SchemaValidator,
  ) {}

  async journalRef(entry: Entry): Promise<JournalRefDto | undefined> {
    if (!entry.journalId) return undefined;
    const names = await this.journals.names([entry.journalId]);
    return { id: entry.journalId, name: names.get(entry.journalId) ?? entry.journalId };
  }

  async detail(entry: Entry, revision: Revision, actor: Actor | null): Promise<EntryDetailDto> {
    const [rows, journalRef] = await Promise.all([
      this.versions(entry, revision),
      this.journalRef(entry),
    ]);
    const [names, scoreOf] = await Promise.all([
      this.people.publicNames([entry.ownerId, ...rows.map((r) => r.createdBy)]),
      this.store.scores(rows, revision),
    ]);
    const content = fullContent(revision.content);
    const summary = summaryView(
      {
        entry,
        revision,
        score: computeScore(content),
        authorship: authorshipOf(entry, revision),
      },
      journalRef,
    );
    return {
      ...summary,
      status: statusOf(entry, revision),
      publication: fullPublication(revision.publication),
      content,
      ...detailsView(revision),
      provenance: answersView(revision.provenance),
      versions: rows.map((row) => this.version(row, scoreOf(row), names)),
      withdrawn: entry.withdrawn
        ? { at: entry.withdrawn.at, reason: entry.withdrawn.reason }
        : undefined,
      schemaVersion: revision.schemaVersion,
      owner: entry.ownerId ? names.get(String(entry.ownerId)) : undefined,
      importedFromV1: Boolean(entry.legacy),
      can: permissionsOn(actor, entry),
    };
  }

  /** An entry at its first version needs no second read. Most entries have only one. */
  private versions(entry: Entry, shown: Revision): Promise<VersionRow[]> {
    const isOnly = entry.publishedVersions === 1 && shown.versionNumber === 1;
    return isOnly ? Promise.resolve([shown]) : this.store.versions(entry);
  }

  version(row: VersionRow, score: ScoreDto, names: Map<string, PersonDto>): VersionSummaryDto {
    return {
      version: row.versionNumber ?? 0,
      publishedAt: row.publishedAt ?? row.updatedAt,
      by: row.createdBy ? names.get(String(row.createdBy)) : undefined,
      changeNote: row.changeNote,
      score,
      schemaVersion: row.schemaVersion,
      hidden: Boolean(row.hidden),
      hiddenReason: row.hidden?.reason,
    };
  }

  async versionOf(revision: Revision): Promise<VersionSummaryDto> {
    const names = await this.people.publicNames([revision.createdBy]);
    return this.version(revision, computeScore(revision.content), names);
  }

  /** The editable state. When nothing is open it is the published version, with its number as rev. */
  async working(entry: Entry, revision: Revision, actor: Actor): Promise<WorkingCopyDto> {
    const isOpen = entry.workingRevisionId?.equals(revision._id) ?? false;
    const publication = fullPublication(revision.publication);
    const content = fullContent(revision.content);
    return {
      id: entry.shortid,
      rev: isOpen ? revision.rev : entry.publishedVersions,
      state: revision.state,
      publication,
      content,
      ...detailsView(revision),
      provenance: answersView(revision.provenance),
      score: computeScore(content),
      changeNote: isOpen ? revision.changeNote : '',
      journalRef: await this.journalRef(entry),
      journalSource: entry.journalSource,
      duplicates: await this.duplicates(entry, actor),
      publishedVersion: entry.publishedVersions || undefined,
      problems: isOpen ? this.problems(entry, revision) : [],
      can: permissionsOn(actor, entry),
      messages: await this.messages(entry),
    };
  }

  /** Everything that stops this revision from being sent or published. */
  problems(entry: Entry, revision: Revision): Problem[] {
    const own = submissionProblems({
      publication: fullPublication(revision.publication),
      content: fullContent(revision.content),
      details: fullDetails(revision.details),
      provenance: revision.provenance ?? {},
      changeNote: revision.changeNote,
      publishedVersions: entry.publishedVersions,
    });
    return [...own, ...this.schema.problems(toSchemaDocument(entry, revision))];
  }

  /** Other entries for the same paper that this person may know about. */
  async duplicates(entry: Entry, actor: Actor): Promise<DuplicateDto[]> {
    const others = (await this.store.duplicatesOf(entry)).filter(
      (other) =>
        (other.publishedRevisionId && !other.withdrawn) ||
        (other.workingRevisionId && can(actor, 'entry.readUnpublished', factsOf(other))),
    );
    const shown = others.flatMap((other) => {
      const id = other.publishedRevisionId ?? other.workingRevisionId;
      return id ? [{ other, id }] : [];
    });
    const titles = await this.store.visibleTitles(shown.map((s) => s.id));
    return shown.flatMap(({ other, id }) => {
      const title = titles.get(String(id));
      return title === undefined ? [] : [{ id: other.shortid, title }];
    });
  }

  private async messages(entry: Entry): Promise<MessageDto[]> {
    const notes = await this.store.messages(entry._id);
    const names = await this.people.publicNames(notes.map((n) => n.authorId));
    return notes.map((note) => messageView(note, names));
  }
}

const messageView = (note: Note, names: Map<string, PersonDto>): MessageDto => ({
  id: String(note._id),
  at: note.createdAt,
  from: names.get(String(note.authorId)) ?? { id: '', name: 'A registered user' },
  audience: note.audience,
  text: note.text,
});
