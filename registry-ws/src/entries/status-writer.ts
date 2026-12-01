import { ConflictException, Injectable } from '@nestjs/common';
import type { Entry, Revision } from '../models';
import type { Action, Actor } from '../permissions/permissions';
import type { EntryDetailDto } from './dto/views';
import { notFound, roleFor } from './entry-access';
import type { FlagInput, ReasonInput, VersionInput } from './entry-writer';
import { clean } from './text';
import { idOf, WriterTools } from './writer-tools';

/** Changes to what the public can see of something already published. */
@Injectable()
export class StatusWriter {
  constructor(private readonly tools: WriterTools) {}

  async flag(actor: Actor, shortid: string, input: FlagInput): Promise<EntryDetailDto> {
    const { entry, revision } = await this.releasedFor(actor, shortid, 'entry.flag');
    const at = new Date();
    const reason = clean(input.reason);
    const role = roleFor(actor, 'entry.flag', entry);
    const flag = { kind: input.kind, by: idOf(actor), role, at, reason };
    const changed = await this.change(entry, { flag, updatedAt: at }, ['withdrawalRequested']);
    await this.recordPublic(actor, 'entry.flag', entry, 'flagged', revision, reason, {
      kind: input.kind,
    });
    await this.tools.tellOwner(changed, 'flagged', revision, actor);
    return this.tools.detailView(changed, actor);
  }

  async unflag(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    const { entry, revision } = await this.releasedFor(actor, shortid, 'entry.flag');
    if (!entry.flag) throw new ConflictException('This entry has no flag.');
    const changed = await this.change(entry, { updatedAt: new Date() }, ['flag']);
    const reason = clean(input.reason);
    await this.recordPublic(actor, 'entry.flag', entry, 'unflagged', revision, reason);
    return this.tools.detailView(changed, actor);
  }

  /** The stored field is still `withdrawn`, so entries that were withdrawn before stay removed. */
  async remove(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    const { entry, revision } = await this.releasedFor(actor, shortid, 'entry.remove');
    const at = new Date();
    const reason = clean(input.reason);
    const role = roleFor(actor, 'entry.remove', entry);
    const withdrawn = { by: idOf(actor), role, at, reason };
    const changed = await this.change(entry, { withdrawn, updatedAt: at }, ['withdrawalRequested']);
    await this.recordPublic(actor, 'entry.remove', entry, 'removed', revision, reason);
    await this.tools.tellOwner(changed, 'removed', revision, actor);
    return this.tools.detailView(changed, actor);
  }

  async restore(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    const { entry, revision } = await this.publishedFor(actor, shortid, 'entry.remove');
    if (!entry.withdrawn) throw new ConflictException('This entry is not removed.');
    const changed = await this.change(entry, { updatedAt: new Date() }, ['withdrawn']);
    const reason = clean(input.reason);
    await this.recordPublic(actor, 'entry.remove', entry, 'restored', revision, reason);
    return this.tools.detailView(changed, actor);
  }

  async requestRemoval(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    const { entry, revision } = await this.releasedFor(actor, shortid, 'entry.requestRemoval');
    const reason = clean(input.reason);
    const withdrawalRequested = { by: idOf(actor), at: new Date(), reason };
    const changed = await this.change(entry, { withdrawalRequested });
    await this.tools.record(actor, 'entry.requestRemoval', entry, 'removal-requested', { reason });
    await this.tools.tellReviewers(changed, 'message', { ...revision, rev: changed.rev });
    return this.tools.detailView(changed, actor);
  }

  async hideVersion(actor: Actor, shortid: string, input: VersionInput): Promise<EntryDetailDto> {
    const entry = await this.tools.access.require(actor, shortid, 'version.hide');
    const revision = await this.version(entry, input.version);
    const reason = clean(input.reason);
    const hidden = { by: idOf(actor), at: new Date(), reason };
    if (!(await this.tools.store.setHidden(revision, hidden)))
      throw new ConflictException('This version is already hidden.');
    await this.recordPublic(actor, 'version.hide', entry, 'version-hidden', revision, reason);
    return this.tools.detailView(entry, actor);
  }

  async unhideVersion(actor: Actor, shortid: string, input: VersionInput): Promise<EntryDetailDto> {
    const entry = await this.tools.access.require(actor, shortid, 'version.hide');
    const revision = await this.version(entry, input.version);
    if (!(await this.tools.store.setHidden(revision, null)))
      throw new ConflictException('This version is not hidden.');
    const reason = clean(input.reason);
    await this.recordPublic(actor, 'version.hide', entry, 'version-shown', revision, reason);
    return this.tools.detailView(entry, actor);
  }

  private async version(entry: Entry, version: number): Promise<Revision> {
    const revision = await this.tools.store.findVersion(entry, version);
    if (!revision) throw notFound();
    return revision;
  }

  private async publishedFor(
    actor: Actor,
    shortid: string,
    permission: Action,
  ): Promise<{ entry: Entry; revision: Revision }> {
    const entry = await this.tools.access.require(actor, shortid, permission);
    if (!entry.publishedRevisionId)
      throw new ConflictException('This entry has no published version.');
    return { entry, revision: await this.tools.published(entry) };
  }

  /** The same, for something that a removed entry cannot have. */
  private async releasedFor(
    actor: Actor,
    shortid: string,
    permission: Action,
  ): Promise<{ entry: Entry; revision: Revision }> {
    const found = await this.publishedFor(actor, shortid, permission);
    if (found.entry.withdrawn) throw new ConflictException('This entry was removed.');
    return found;
  }

  private async change(
    entry: Entry,
    set: Partial<Entry>,
    unset: (keyof Entry)[] = [],
  ): Promise<Entry> {
    const changed = await this.tools.store.casEntry(entry, set, unset);
    if (!changed) throw await this.tools.conflict(entry.shortid);
    return changed;
  }

  private recordPublic(
    actor: Actor,
    permission: Action,
    entry: Entry,
    action: string,
    revision: Revision,
    reason: string,
    detail: Record<string, unknown> = {},
  ): Promise<void> {
    return this.tools.record(actor, permission, entry, action, {
      revisionId: revision._id,
      reason,
      detail: { version: revision.versionNumber, ...detail },
      isPublic: true,
    });
  }
}
