import { GoneException, Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import type { AuditEvent, Entry, PublicMark, Revision } from '../models';
import { Actor, can } from '../permissions/permissions';
import { SchemaDocument, toSchemaDocument } from '../schema-document/to-schema-document';
import { AuditLog, People } from '../seams';
import { compareFields } from './compare';
import type {
  CompareDto,
  EntryDetailDto,
  EntryDetailsDto,
  FieldDiffDto,
  PersonDto,
  TrailDto,
  TombstoneDto,
  TrailEventDto,
  WorkingCopyDto,
} from './dto/views';
import { EntryAccess, factsOf, notFound } from './entry-access';
import { EntryStore } from './entry-store';
import { detailsView, EntryViews } from './entry-views';
import { removedJsonLd, toJsonLd } from './jsonld';
import { flagView, markedBy, removalView, removed, tombstoneOf, voucherFor } from './marks';
import type { Voucher } from './marks';

const hiddenVersion = (reason: string): GoneException =>
  new GoneException({
    statusCode: 410,
    message: 'This version is hidden.',
    hiddenReason: reason,
  });

/** Every read of one entry. Public reads follow the published pointer only. */
@Injectable()
export class EntryReader {
  constructor(
    private readonly access: EntryAccess,
    private readonly store: EntryStore,
    private readonly views: EntryViews,
    private readonly audit: AuditLog,
    private readonly people: People,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The published version. People who may see unpublished work also get an entry that has none. */
  async get(shortid: string, actor: Actor | null): Promise<EntryDetailDto> {
    const { entry, revision } = await this.visible(shortid, actor);
    return this.detail(entry, revision, actor);
  }

  async version(shortid: string, version: number, actor: Actor | null): Promise<EntryDetailDto> {
    const entry = await this.publicEntry(shortid, actor);
    const revision = await this.visibleVersion(entry, version, actor);
    return this.detail(entry, revision, actor);
  }

  async compare(
    shortid: string,
    from: number,
    to: number,
    actor: Actor | null,
  ): Promise<CompareDto> {
    const entry = await this.publicEntry(shortid, actor);
    const before = await this.visibleVersion(entry, from, actor);
    const after = await this.visibleVersion(entry, to, actor);
    return {
      from: await this.views.versionOf(before),
      to: await this.views.versionOf(after),
      fields: compareFields(before, after),
    };
  }

  /** Public events. The reason shown is the one given to the public. */
  async publicTrail(shortid: string): Promise<TrailDto> {
    const entry = await this.released(shortid);
    const trail = await this.trail(entry, true);
    return {
      events: trail.events.map((event) => ({ ...event, detail: undefined })),
      intact: trail.intact,
    };
  }

  /** The whole trail, for people who may see unpublished work. */
  async fullTrail(actor: Actor, shortid: string): Promise<TrailDto> {
    return this.trail(await this.access.require(actor, shortid, 'entry.readUnpublished'), false);
  }

  async schemaDocument(shortid: string, actor: Actor | null): Promise<SchemaDocument> {
    const { entry, revision } = await this.visible(shortid, actor);
    return toSchemaDocument(entry, revision);
  }

  async details(shortid: string, actor: Actor | null): Promise<EntryDetailsDto> {
    const { entry, revision } = await this.visible(shortid, actor);
    const version = revision.versionNumber ?? entry.publishedVersions;
    return { entry: entry.shortid, version, ...detailsView(revision) };
  }

  async jsonLd(shortid: string): Promise<Record<string, unknown>> {
    const shown = await this.access.loadShown(shortid);
    if (shown.entry.withdrawn && shown.entry.publishedRevisionId) {
      const tombstone = await this.tombstone(shown.entry, shown.revision);
      return removedJsonLd(tombstone, this.config.publicOrigin);
    }
    const { entry, revision } = await this.show(shown, null);
    return toJsonLd(await this.detail(entry, revision, null), this.config.publicOrigin);
  }

  /** The editable state. Reading never opens a working copy. */
  async working(actor: Actor, shortid: string): Promise<WorkingCopyDto> {
    const entry = await this.access.require(actor, shortid, 'entry.readUnpublished');
    const revision = await this.store.findRevision(
      entry.workingRevisionId ?? entry.publishedRevisionId,
    );
    if (!revision) throw notFound();
    return this.views.working(entry, revision, actor);
  }

  /** What the open copy changes against the published version. */
  async workingDiff(actor: Actor, shortid: string): Promise<FieldDiffDto[]> {
    const entry = await this.access.require(actor, shortid, 'entry.readUnpublished');
    const published = await this.store.findRevision(entry.publishedRevisionId);
    const working = await this.store.findRevision(entry.workingRevisionId);
    return compareFields(published, working ?? published);
  }

  /** An entry that is or was public. */
  private async released(shortid: string): Promise<Entry> {
    const entry = await this.access.load(shortid);
    if (!entry.publishedRevisionId) throw notFound();
    return entry;
  }

  /** The same, when its answers may be shown to this reader. */
  private async publicEntry(shortid: string, actor: Actor | null): Promise<Entry> {
    const entry = await this.released(shortid);
    if (entry.withdrawn && !can(actor, 'entry.readUnpublished', factsOf(entry)))
      throw removed(
        await this.tombstone(entry, await this.store.findRevision(entry.publishedRevisionId)),
      );
    return entry;
  }

  /** What stays public of a removed entry. */
  private async tombstone(entry: Entry, revision: Revision | null): Promise<TombstoneDto> {
    const mark = entry.withdrawn!;
    const voucher = await this.vouch(
      entry,
      mark,
      ['removed', 'withdrawn'],
      ['restored', 'reinstated'],
    );
    const shown = revision && !revision.hidden ? revision.publication : undefined;
    return tombstoneOf(entry, shown, removalView(mark, voucher));
  }

  /** Names who set a notice, which the row alone cannot prove. */
  private async detail(
    entry: Entry,
    revision: Revision,
    actor: Actor | null,
  ): Promise<EntryDetailDto> {
    const view = await this.views.detail(entry, revision, actor);
    if (!entry.flag) return view;
    const voucher = await this.vouch(entry, entry.flag, ['flagged'], ['unflagged']);
    return { ...view, flag: flagView(entry.flag, voucher) };
  }

  private async vouch(
    entry: Entry,
    mark: PublicMark,
    actions: readonly string[],
    undone: readonly string[],
  ): Promise<Voucher | undefined> {
    const trail = await this.audit.read(String(entry._id), { publicOnly: true });
    const names = await this.people.publicNames([markedBy(mark)]);
    return voucherFor(mark, actions, undone, trail, names);
  }

  private async visible(
    shortid: string,
    actor: Actor | null,
  ): Promise<{ entry: Entry; revision: Revision }> {
    return this.show(await this.access.loadShown(shortid), actor);
  }

  private async show(
    { entry, revision }: { entry: Entry; revision: Revision | null },
    actor: Actor | null,
  ): Promise<{ entry: Entry; revision: Revision }> {
    const mayReadAll = can(actor, 'entry.readUnpublished', factsOf(entry));
    if (!entry.publishedRevisionId && !mayReadAll) throw notFound();
    if (entry.withdrawn && !mayReadAll) throw removed(await this.tombstone(entry, revision));
    if (!revision) throw notFound();
    if (revision.hidden && !mayReadAll) throw hiddenVersion(revision.hidden.reason);
    return { entry, revision };
  }

  private async visibleVersion(
    entry: Entry,
    version: number,
    actor: Actor | null,
  ): Promise<Revision> {
    const revision = await this.store.findVersion(entry, version);
    if (!revision) throw notFound();
    if (revision.hidden && !can(actor, 'entry.readUnpublished', factsOf(entry)))
      throw hiddenVersion(revision.hidden.reason);
    return revision;
  }

  private async trail(entry: Entry, publicOnly: boolean): Promise<TrailDto> {
    const { events, intact } = await this.audit.read(String(entry._id), { publicOnly });
    const names = await this.people.publicNames(events.map((e) => e.actorId));
    // Every entry made in v3 has public events. An import may predate the trail.
    const complete = events.length > 0 || Boolean(entry.legacy);
    return { events: events.map((e) => trailEvent(e, names)), intact: intact && complete };
  }
}

function trailEvent(event: AuditEvent, names: Map<string, PersonDto>): TrailEventDto {
  const version = event.detail?.version;
  return {
    seq: event.seq,
    at: event.at,
    actor: event.actorId ? (names.get(String(event.actorId)) ?? null) : null,
    role: event.actorRole,
    action: event.action,
    version: typeof version === 'number' ? version : undefined,
    changedFields: event.changedFields,
    reason: event.reason,
    scoreBefore: event.scoreBefore,
    scoreAfter: event.scoreAfter,
    detail: event.detail,
  };
}
