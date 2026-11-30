import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Entry, Revision } from '../models';
import { JournalAssigner, JournalFields } from './journal-assigner';
import { WriterTools } from './writer-tools';

export interface Published {
  entry: Entry;
  revision: Revision;
}

/**
 * Makes a revision public. There are no transactions, so the order matters:
 * 1. write the new revision with the next version number
 * 2. switch the pointer on the entry, only if nobody changed the entry
 * 3. mark the old version as superseded
 * A crash after step 1 leaves a revision that nothing points to. Public reads follow the pointer.
 */
@Injectable()
export class Publisher {
  constructor(
    private readonly tools: WriterTools,
    private readonly journals: JournalAssigner,
  ) {}

  async publish(
    entry: Entry,
    draft: Revision,
    previous: Revision | null,
    set: Partial<Pick<Entry, 'workingRevisionId'>> = {},
  ): Promise<Published> {
    const fields = await this.journalFields(entry, draft, previous);
    const now = new Date();
    const revision: Revision = {
      ...draft,
      state: 'published',
      versionNumber: entry.publishedVersions + 1,
      publishedAt: now,
      publication: {
        ...draft.publication,
        journal: await this.journals.displayName(fields.journalId, draft.publication.journal),
      },
    };
    const current = await this.writeVersion(entry, revision);
    const published = await this.tools.store.casEntry(
      current,
      {
        ...fields,
        ...set,
        publishedRevisionId: revision._id,
        publishedVersions: revision.versionNumber,
        isAiGenerated: this.tools.aiMark(entry, revision),
        updatedAt: now,
      },
      ['assignedTo'],
    );
    if (!published) {
      await this.tools.store.releaseVersion(revision._id);
      throw await this.tools.conflict(entry.shortid);
    }
    if (previous) await this.tools.store.supersede(previous._id);
    return { entry: published, revision };
  }

  /**
   * Writes the revision. When an unfinished publication holds the number, the entry is changed
   * first, so that publication can no longer complete, and then its number is freed.
   */
  private async writeVersion(entry: Entry, revision: Revision): Promise<Entry> {
    if (await this.tools.store.insertRevision(revision)) return entry;
    const number = entry.publishedVersions + 1;
    const holder = await this.tools.store.versionHolder(entry._id, number);
    const fenced = await this.tools.store.casEntry(entry, { updatedAt: new Date() });
    if (fenced && holder) await this.tools.store.releaseVersion(holder);
    if (fenced && (await this.tools.store.insertRevision(revision))) return fenced;
    throw await this.tools.conflict(entry.shortid);
  }

  /** A changed identifier can move a published entry to another journal, once it is approved. */
  private async journalFields(
    entry: Entry,
    draft: Revision,
    previous: Revision | null,
  ): Promise<JournalFields> {
    const { journalId, journalSource } = entry;
    const kept = {
      journalId,
      journalSource,
      normalised: this.journals.normalise(draft.publication),
    };
    if (!previous) return kept;
    try {
      const known = this.journals.normalise(previous.publication);
      const moved = await this.journals.reassign(entry, draft.publication, known);
      if (!moved) return kept;
      return {
        journalId: moved.journalId,
        journalSource: moved.journalSource,
        normalised: moved.normalised,
      };
    } catch (err) {
      if (err instanceof ServiceUnavailableException) return kept;
      throw err;
    }
  }
}
