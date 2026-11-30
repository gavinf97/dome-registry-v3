import { ConflictException, Injectable } from '@nestjs/common';
import type { Entry, Revision } from '../models';
import type { Action, Actor } from '../permissions/permissions';
import type { EntryDetailDto } from './dto/views';
import { notFound } from './entry-access';
import type { ReasonInput, VersionInput } from './entry-writer';
import { clean } from './text';
import { idOf, WriterTools } from './writer-tools';

/** Changes to what the public can see of something already published. */
@Injectable()
export class StatusWriter {
  constructor(private readonly tools: WriterTools) {}

  async withdraw(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    const { entry, revision } = await this.publishedFor(actor, shortid, 'entry.withdraw');
    if (entry.withdrawn) throw new ConflictException('This entry is already withdrawn.');
    const reason = clean(input.reason);
    const at = new Date();
    const withdrawn = { by: idOf(actor), at, reason };
    const changed = await this.change(entry, { withdrawn, updatedAt: at }, ['withdrawalRequested']);
    await this.recordPublic(actor, 'entry.withdraw', entry, 'withdrawn', revision, reason);
    await this.tools.tellOwner(changed, 'withdrawn', revision, actor);
    return this.tools.detailView(changed, actor);
  }

  async reinstate(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    const { entry, revision } = await this.publishedFor(actor, shortid, 'entry.withdraw');
    if (!entry.withdrawn) throw new ConflictException('This entry is not withdrawn.');
    const changed = await this.change(entry, { updatedAt: new Date() }, ['withdrawn']);
    const reason = clean(input.reason);
    await this.recordPublic(actor, 'entry.withdraw', entry, 'reinstated', revision, reason);
    return this.tools.detailView(changed, actor);
  }

  async requestWithdrawal(
    actor: Actor,
    shortid: string,
    input: ReasonInput,
  ): Promise<EntryDetailDto> {
    const { entry, revision } = await this.publishedFor(actor, shortid, 'entry.requestWithdrawal');
    if (entry.withdrawn) throw new ConflictException('This entry is already withdrawn.');
    const reason = clean(input.reason);
    const withdrawalRequested = { by: idOf(actor), at: new Date(), reason };
    const changed = await this.change(entry, { withdrawalRequested });
    await this.tools.record(actor, 'entry.requestWithdrawal', entry, 'withdrawal-requested', {
      reason,
    });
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
  ): Promise<void> {
    return this.tools.record(actor, permission, entry, action, {
      revisionId: revision._id,
      reason,
      detail: { version: revision.versionNumber },
      isPublic: true,
    });
  }
}
