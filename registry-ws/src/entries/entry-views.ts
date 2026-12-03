import { Injectable } from '@nestjs/common';
import { currentDetails } from '../details/definition';
import { fullDetails } from '../details/read';
import type { AnswerProvenance, Entry, Note, Revision } from '../models';
import { relationTo } from '../permissions/claims';
import { Actor, can } from '../permissions/permissions';
import { SchemaValidator } from '../schema-document/schema-validator';
import { needsAcceptance, Problem, submissionProblems } from '../schema-document/submission-rules';
import { toSchemaDocument } from '../schema-document/to-schema-document';
import { computeScore, unreported } from '../scoring/score';
import { JournalDirectory, People } from '../seams';
import { authorshipOf } from './authorship';
import type { Authorship } from './authorship';
import { factsOf, permissionsOn } from './entry-access';
import { EntryStore, VersionRow } from './entry-store';
import { doiUrl } from './doi';
import { flagView, markedBy } from './marks';
import { publicState, wireState } from './public-state';
import type {
  AnswerDto,
  DuplicateDto,
  EntryDetailDto,
  EntrySummaryDto,
  JournalRefDto,
  MessageDto,
  PersonDto,
  ReturnedDto,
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

export interface SummarySource {
  entry: Pick<Entry, 'shortid' | 'isAiGenerated' | 'publishedVersions' | 'flag'>;
  revision: Pick<Revision, 'publication' | 'publishedAt' | 'versionNumber' | 'updatedAt'>;
  score: ScoreDto;
  authorship: Authorship;
}

export function summaryView(
  source: SummarySource,
  names: Map<string, PersonDto>,
  journalRef?: JournalRefDto,
): EntrySummaryDto {
  const { entry, revision, score, authorship } = source;
  const flag = flagView(entry.flag);
  const { title, authors, journal, year, doi } = fullPublication(revision.publication);
  const link = doiUrl(doi);
  return {
    id: entry.shortid,
    title,
    authors,
    journal,
    journalRef,
    year,
    doi,
    ...(link ? { doiUrl: link } : {}),
    score,
    isAiGenerated: entry.isAiGenerated ?? null,
    authorship,
    ...(flag ? { flag } : {}),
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
      this.people.publicNames([
        entry.ownerId,
        markedBy(entry.flag),
        ...rows.map((r) => r.createdBy),
      ]),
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
      names,
      journalRef,
    );
    return {
      ...summary,
      status: publicState(entry, entry.publishedRevisionId ? null : revision),
      publication: fullPublication(revision.publication),
      content,
      unreported: unreported(content),
      ...detailsView(revision),
      provenance: answersView(revision.provenance),
      versions: rows.map((row) => this.version(row, scoreOf(row), names)),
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
    const messages = await this.messages(entry);
    const returned = isOpen ? returnedView(revision, messages) : undefined;
    return {
      id: entry.shortid,
      rev: isOpen ? revision.rev : entry.publishedVersions,
      state: wireState(revision.state),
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
      messages,
      ...(returned ? { returned } : {}),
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

  /** Other entries for the same paper that this person may know about, and what they can do. */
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
    if (!shown.length) return [];
    const [papers, orcid] = await Promise.all([
      this.store.visiblePapers(shown.map((s) => s.id)),
      this.people.verifiedOrcid(actor.accountId),
    ]);
    return shown.flatMap(({ other, id }) => {
      const paper = papers.get(String(id));
      if (paper === undefined) return [];
      const relation = relationTo(actor.accountId, orcid, {
        ownerId: other.ownerId ? String(other.ownerId) : null,
        locked: other.locked,
        purged: Boolean(other.purgedAt),
        v1OwnerOrcid: other.legacy?.ownerOrcid,
        authorOrcids: paper.authorOrcids,
      });
      return [{ id: other.shortid, title: paper.title, relation }];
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

/** Old rows wrote the message just after the decision. New ones use one time for both. */
const RETURN_WINDOW_MS = 60_000;

/** The message a reviewer sent with a copy that went back to draft. */
function returnedView(revision: Revision, messages: MessageDto[]): ReturnedDto | undefined {
  const { decidedAt, decidedBy } = revision;
  if (wireState(revision.state) !== 'draft' || !decidedAt || !decidedBy) return undefined;
  const message = messages.find((m) => {
    const after = m.at.getTime() - decidedAt.getTime();
    return m.from.id === String(decidedBy) && after >= 0 && after <= RETURN_WINDOW_MS;
  });
  return message && { at: decidedAt, from: message.from, text: message.text };
}
