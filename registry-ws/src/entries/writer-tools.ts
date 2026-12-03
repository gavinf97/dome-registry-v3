import {
  ConflictException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import type { Entry, Revision } from '../models';
import type { Action, Actor } from '../permissions/permissions';
import { isDrafted, Problem } from '../schema-document/submission-rules';
import { fullDetails } from '../details/read';
import { DOME_FIELD_PATHS } from '../scoring/fields';
import { computeScore } from '../scoring/score';
import { Alerts, AuditInput, AuditLog, MailTemplate, People } from '../seams';
import type { EntryDetailDto, WorkingCopyDto } from './dto/views';
import { EntryAccess, notFound, roleFor } from './entry-access';
import { EntryStore } from './entry-store';
import { EntryViews } from './entry-views';
import { fullContent, fullPublication, storedPublication } from './text';

/** The states in which an owner may change or discard a working copy. */
export const EDITABLE: Revision['state'][] = ['draft', 'changes_requested', 'rejected'];

const DRAFT_TEXT = 'This entry is a draft and is not with the reviewers.';

export const idOf = (actor: Actor): Types.ObjectId => new Types.ObjectId(actor.accountId);

const STATE_TEXT: Record<Revision['state'], string> = {
  draft: DRAFT_TEXT,
  submitted: 'This entry is with the reviewers.',
  changes_requested: DRAFT_TEXT,
  published: 'This version is already published.',
  rejected: 'This entry was declined.',
  superseded: 'This copy was replaced by a newer one.',
};

/** Facts about one revision that a copy does not inherit. */
const OWN_FIELDS = [
  'versionNumber',
  'hidden',
  'publishedAt',
  'decidedAt',
  'decidedBy',
  'possibleDuplicateOf',
  'submitterIsAuthor',
] as const;

type Recorded = Partial<
  Pick<
    AuditInput,
    'revisionId' | 'changedFields' | 'reason' | 'scoreBefore' | 'scoreAfter' | 'detail' | 'isPublic'
  >
>;

/** What the parts of the write path share. */
@Injectable()
export class WriterTools {
  constructor(
    readonly store: EntryStore,
    readonly access: EntryAccess,
    readonly views: EntryViews,
    private readonly audit: AuditLog,
    private readonly alerts: Alerts,
    private readonly people: People,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Writes one event to the trail of the entry. Field values never go into the trail. */
  record(
    actor: Actor,
    permission: Action,
    entry: Entry,
    action: string,
    event: Recorded = {},
  ): Promise<void> {
    return this.audit.append({
      stream: String(entry._id),
      actor,
      actorRole: roleFor(actor, permission, entry),
      action,
      isPublic: false,
      ...event,
    });
  }

  async tellOwner(
    entry: Entry,
    template: MailTemplate,
    revision: Revision,
    actor: Actor,
  ): Promise<void> {
    if (!entry.ownerId || String(entry.ownerId) === actor.accountId) return;
    const key = `${template}:${String(entry._id)}:${String(revision._id)}:${entry.rev}`;
    const data = await this.mailData(entry, revision);
    await this.alerts.toAccount(entry.ownerId, template, data, key);
  }

  async confirmToOwner(entry: Entry, template: MailTemplate, revision: Revision): Promise<void> {
    if (!entry.ownerId) return;
    const key = `${template}:${String(revision._id)}:${revision.rev}`;
    const data = await this.mailData(entry, revision);
    await this.alerts.toAccount(entry.ownerId, template, data, key);
  }

  async tellReviewers(entry: Entry, template: MailTemplate, revision: Revision): Promise<void> {
    // Sending and taking back over and over tells reviewers once an hour about each entry.
    const hourly = template === 'new-submission' || template === 'taken-back';
    const what = hourly
      ? `${String(entry._id)}:${new Date().toISOString().slice(0, 13)}`
      : `${String(revision._id)}:${revision.rev}`;
    const key = `${template}:reviewers:${what}`;
    const data = await this.mailData(entry, revision);
    await this.alerts.toReviewers(entry.journalId, template, data, key);
  }

  /** The working revision, which must still be at `rev` and in one of the states. */
  async workingAt(entry: Entry, rev: number, states: Revision['state'][]): Promise<Revision> {
    const working = await this.store.findRevision(entry.workingRevisionId);
    if (!working || working.rev !== rev) throw await this.conflict(entry.shortid);
    if (!states.includes(working.state))
      throw await this.conflict(entry.shortid, `${STATE_TEXT[working.state]} Reload the page.`);
    return working;
  }

  async published(entry: Entry): Promise<Revision> {
    const revision = await this.store.findRevision(entry.publishedRevisionId);
    if (!revision) throw notFound();
    return revision;
  }

  /** A copy for the next step. Submitted and published revisions are never changed in place. */
  copy(base: Revision, over: Partial<Revision>): Revision {
    const now = new Date();
    const next: Revision = {
      ...base,
      basedOn: base._id,
      createdAt: now,
      updatedAt: now,
      rev: base.rev + 1,
      ...over,
      _id: new Types.ObjectId(),
    };
    for (const key of OWN_FIELDS) if (!(key in over)) delete next[key];
    next.publication = storedPublication(next.publication);
    next.content = fullContent(next.content);
    next.details = fullDetails(next.details);
    next.score = computeScore(next.content);
    return next;
  }

  /** Points the entry at a new working revision. The revision is written first. */
  async switchWorking(entry: Entry, next: Revision): Promise<Entry> {
    await this.store.insertRevision(next);
    const switched = await this.store.casEntry(entry, {
      workingRevisionId: next._id,
      updatedAt: next.updatedAt,
    });
    if (!switched) throw await this.conflict(entry.shortid);
    return switched;
  }

  /**
   * True when one of the 21 answers began as a tool draft. Imports keep their mark. Details do not
   * count, because the mark is part of the old routes and of the v1.0.0 export.
   */
  aiMark(entry: Entry, revision: Pick<Revision, 'provenance'>): boolean | null {
    if (DOME_FIELD_PATHS.some((path) => isDrafted(revision.provenance?.[path]))) return true;
    return entry.legacy ? entry.isAiGenerated : false;
  }

  requireNoProblems(problems: Problem[], message: string): void {
    if (problems.length)
      throw new UnprocessableEntityException({ statusCode: 422, message, problems });
  }

  async conflict(
    shortid: string,
    message = 'Someone else changed this entry first, so compare the two texts before you save again.',
  ): Promise<ConflictException> {
    const entry = await this.access.load(shortid);
    const revision =
      (await this.store.findRevision(entry.workingRevisionId)) ?? (await this.published(entry));
    const isOpen = revision._id.equals(entry.workingRevisionId ?? undefined);
    return new ConflictException({
      statusCode: 409,
      message,
      current: {
        rev: isOpen ? revision.rev : entry.publishedVersions,
        updatedAt: revision.updatedAt,
        updatedByName: await this.lastEditor(entry),
      },
    });
  }

  async workingView(entry: Entry, revision: Revision, actor: Actor): Promise<WorkingCopyDto> {
    return this.views.working(entry, revision, actor);
  }

  /** The published version, or the working copy of an entry that has none. */
  async detailView(entry: Entry, actor: Actor): Promise<EntryDetailDto> {
    const revision = await this.store.findRevision(
      entry.publishedRevisionId ?? entry.workingRevisionId,
    );
    if (!revision) throw notFound();
    return this.views.detail(entry, revision, actor);
  }

  private async lastEditor(entry: Entry): Promise<string> {
    const { events } = await this.audit.read(String(entry._id), { publicOnly: false });
    const id = events.at(-1)?.actorId;
    const names = await this.people.publicNames([id]);
    return (id && names.get(String(id))?.name) || 'A registered user';
  }

  /** The change is already made, so a journal that cannot be read is left out of the alert. */
  private async mailData(entry: Entry, revision: Revision): Promise<Record<string, string>> {
    const journal = await this.views.journalRef(entry).catch(() => undefined);
    return {
      shortid: entry.shortid,
      ...(journal ? { journal: journal.name } : {}),
      title: fullPublication(revision.publication).title,
      url: `${this.config.publicOrigin}/review/${entry.shortid}`,
    };
  }
}
