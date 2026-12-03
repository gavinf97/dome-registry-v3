import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, UpdateQuery } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import {
  COPILOT_ANSWERS_MODEL,
  COPILOT_RUN_MODEL,
  ENTRY_MODEL,
  NOTE_MODEL,
  REVISION_MODEL,
} from '../models';
import { computeScore, isCurrent } from '../scoring/score';
import type { ScoreDto } from './dto/views';
import { PublicIndex } from './public-index';
import { authorOrcidsOf } from './text';
import type { CopilotAnswers, CopilotRun, Entry, Note, Revision, RevisionState } from '../models';

const DUPLICATE_KEY = 11000;
const isDuplicate = (err: unknown): boolean => (err as { code?: unknown }).code === DUPLICATE_KEY;

export type VersionRow = Omit<Revision, 'content' | 'details' | 'provenance' | 'publication'>;

/** Every database call of the write path. One document per call, because there are no transactions. */
@Injectable()
export class EntryStore {
  private readonly logger = new Logger(EntryStore.name);

  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    @InjectModel(NOTE_MODEL) private readonly notes: Model<Note>,
    @InjectModel(COPILOT_RUN_MODEL) private readonly runs: Model<CopilotRun>,
    @InjectModel(COPILOT_ANSWERS_MODEL) private readonly kept: Model<CopilotAnswers>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly index: PublicIndex,
  ) {}

  private get ms(): number {
    return this.config.mongo.maxTimeMs;
  }

  findEntry(shortid: string): Promise<Entry | null> {
    return this.entries.findOne({ shortid }).maxTimeMS(this.ms).lean<Entry>();
  }

  /** An entry with the revision it shows: the published one, else the open one. */
  async findShown(shortid: string): Promise<{ entry: Entry; revision: Revision | null } | null> {
    const [row] = await this.entries
      .aggregate<{ entry: Entry; shown: Revision[] }>([
        { $match: { shortid } },
        { $limit: 1 },
        {
          $project: {
            entry: '$$ROOT',
            shownId: { $ifNull: ['$publishedRevisionId', '$workingRevisionId'] },
          },
        },
        {
          $lookup: {
            from: this.revisions.collection.name,
            localField: 'shownId',
            foreignField: '_id',
            as: 'shown',
          },
        },
      ])
      .option({ maxTimeMS: this.ms });
    if (!row) return null;
    return { entry: row.entry, revision: row.shown[0] ?? null };
  }

  findRevision(id: Types.ObjectId | null): Promise<Revision | null> {
    if (!id) return Promise.resolve(null);
    return this.revisions.findOne({ _id: id }).maxTimeMS(this.ms).lean<Revision>();
  }

  /** Drafted answers that wait for an entry that no longer needs them. */
  async forgetDrafts(entryId: Types.ObjectId): Promise<void> {
    await this.kept.deleteMany({ entryId }).maxTimeMS(this.ms);
  }

  /** Records the first submission. Later ones keep the first date. */
  async markSent(id: Types.ObjectId): Promise<Date> {
    const now = new Date();
    await this.entries
      .updateOne({ _id: id, sentAt: { $exists: false } }, { $set: { sentAt: now } })
      .maxTimeMS(this.ms);
    const row = await this.entries
      .findById(id)
      .select('sentAt')
      .maxTimeMS(this.ms)
      .lean<Pick<Entry, 'sentAt'>>();
    return row?.sentAt ?? now;
  }

  /** One public version. Numbers above the pointer belong to an unfinished publication. */
  findVersion(entry: Entry, version: number): Promise<Revision | null> {
    if (version < 1 || version > entry.publishedVersions) return Promise.resolve(null);
    return this.revisions
      .findOne({ entryId: entry._id, versionNumber: version })
      .maxTimeMS(this.ms)
      .lean<Revision>();
  }

  versions(entry: Entry): Promise<VersionRow[]> {
    return this.revisions
      .find(
        { entryId: entry._id, versionNumber: { $gte: 1, $lte: entry.publishedVersions } },
        { content: 0, details: 0, provenance: 0, publication: 0 },
      )
      .sort({ versionNumber: -1 })
      .limit(500)
      .maxTimeMS(this.ms)
      .lean<VersionRow[]>();
  }

  /** False when the short id is taken. */
  async insertEntry(entry: Entry): Promise<boolean> {
    try {
      await this.entries.create(entry);
      return true;
    } catch (err) {
      if (isDuplicate(err)) return false;
      throw err;
    }
  }

  /** False when the version number is taken. */
  async insertRevision(revision: Revision): Promise<boolean> {
    try {
      await this.revisions.create(revision);
      return true;
    } catch (err) {
      if (isDuplicate(err)) return false;
      throw err;
    }
  }

  /** Changes an entry only if nobody changed it since it was read. Null when somebody did. */
  async casEntry(
    entry: Entry,
    set: UpdateQuery<Entry>['$set'],
    unset: (keyof Entry)[] = [],
  ): Promise<Entry | null> {
    const update: UpdateQuery<Entry> = { $set: set, $inc: { rev: 1 } };
    if (unset.length) update.$unset = Object.fromEntries(unset.map((k) => [k, 1]));
    const changed = await this.entries
      .findOneAndUpdate({ _id: entry._id, rev: entry.rev }, update, { new: true })
      .maxTimeMS(this.ms)
      .lean<Entry>();
    if (changed && (entry.publishedRevisionId || changed.publishedRevisionId))
      await this.index.changed(entry._id);
    return changed;
  }

  /** Changes a working revision only if it is still in the state and rev that were read. */
  casRevision(
    revision: Revision,
    states: RevisionState[],
    set: UpdateQuery<Revision>['$set'],
    unset: (keyof Revision)[] = [],
  ): Promise<Revision | null> {
    const update: UpdateQuery<Revision> = { $set: set, $inc: { rev: 1 } };
    if (unset.length) update.$unset = Object.fromEntries(unset.map((k) => [k, 1]));
    return this.revisions
      .findOneAndUpdate({ _id: revision._id, rev: revision.rev, state: { $in: states } }, update, {
        new: true,
      })
      .maxTimeMS(this.ms)
      .lean<Revision>();
  }

  /**
   * Marks a revision that nothing points to any more. Reads follow pointers, so a fault here is
   * logged and does not undo the change that came before it.
   */
  async supersede(id: Types.ObjectId): Promise<void> {
    try {
      await this.revisions
        .updateOne({ _id: id }, { $set: { state: 'superseded' } })
        .maxTimeMS(this.ms);
    } catch {
      this.logger.warn(`Revision ${String(id)} could not be marked as superseded.`);
    }
  }

  /** The revision that holds a version number, published or not. */
  async versionHolder(entryId: Types.ObjectId, version: number): Promise<Types.ObjectId | null> {
    const holder = await this.revisions
      .findOne({ entryId, versionNumber: version }, { _id: 1 })
      .maxTimeMS(this.ms)
      .lean<{ _id: Types.ObjectId }>();
    return holder?._id ?? null;
  }

  /** Frees the version number of one revision that never became public. */
  async releaseVersion(id: Types.ObjectId): Promise<void> {
    await this.revisions
      .updateOne({ _id: id }, { $set: { state: 'superseded' }, $unset: { versionNumber: 1 } })
      .maxTimeMS(this.ms);
  }

  async setHidden(revision: Revision, hidden: Revision['hidden'] | null): Promise<boolean> {
    const result = await this.revisions
      .updateOne(
        { _id: revision._id, hidden: { $exists: hidden === null } },
        hidden ? { $set: { hidden } } : { $unset: { hidden: 1 } },
      )
      .maxTimeMS(this.ms);
    if (result.modifiedCount !== 1) return false;
    await this.index.changed(revision.entryId);
    return true;
  }

  /** Moves the entry up in lists ordered by date. Changes nothing else. */
  async touch(entry: Entry, at: Date): Promise<void> {
    await this.entries
      .updateOne({ _id: entry._id }, { $set: { updatedAt: at } })
      .maxTimeMS(this.ms);
  }

  /** Removes the content of a purged entry. The entry itself stays as a tombstone. */
  async deleteContent(entryId: Types.ObjectId): Promise<void> {
    await this.revisions.deleteMany({ entryId }).maxTimeMS(this.ms);
    await this.notes.deleteMany({ entryId }).maxTimeMS(this.ms);
  }

  async addMessage(
    entryId: Types.ObjectId,
    authorId: Types.ObjectId,
    text: string,
    createdAt = new Date(),
  ): Promise<void> {
    await this.notes.create({ entryId, authorId, audience: 'owner', text, createdAt });
  }

  /** The newest messages to the owner, oldest first. */
  async messages(entryId: Types.ObjectId): Promise<Note[]> {
    const notes = await this.notes
      .find({ entryId, audience: 'owner' })
      .sort({ createdAt: -1, _id: -1 })
      .limit(200)
      .maxTimeMS(this.ms)
      .lean<Note[]>();
    return notes.reverse();
  }

  /** Copilot runs of one person, for this entry or not yet tied to one. */
  async runsOf(
    accountId: Types.ObjectId,
    entryId: Types.ObjectId,
    ids: string[],
  ): Promise<Map<string, CopilotRun>> {
    if (!ids.length) return new Map();
    const runs = await this.runs
      .find({ _id: { $in: ids }, accountId, $or: [{ entryId }, { entryId: { $exists: false } }] })
      .limit(50)
      .maxTimeMS(this.ms)
      .lean<CopilotRun[]>();
    return new Map(runs.map((r) => [String(r._id), r]));
  }

  duplicatesOf(entry: Entry): Promise<Entry[]> {
    const same = (['doi', 'pmid', 'pmcid'] as const)
      .filter((k) => entry.normalised?.[k])
      .map((k) => ({ [`normalised.${k}`]: entry.normalised[k] }));
    if (!same.length) return Promise.resolve([]);
    return this.entries
      .find({ _id: { $ne: entry._id }, purgedAt: { $exists: false }, $or: same })
      .limit(10)
      .maxTimeMS(this.ms)
      .lean<Entry[]>();
  }

  /**
   * Other entries for the same paper that are released, or waiting for review, whoever sent them.
   * Decision 0009. Stored on a submitted revision for its reviewers, never shown to the sender.
   */
  async possibleDuplicates(entry: Entry): Promise<Types.ObjectId[]> {
    const others = await this.duplicatesOf(entry);
    const released = others.filter((o) => o.publishedRevisionId && !o.withdrawn);
    const working = others.filter((o) => !released.includes(o) && o.workingRevisionId && o.sentAt);
    const waiting = working.length
      ? await this.revisions
          .find(
            { _id: { $in: working.map((o) => o.workingRevisionId) }, state: 'submitted' },
            { entryId: 1 },
          )
          .limit(working.length)
          .maxTimeMS(this.ms)
          .lean<Pick<Revision, '_id' | 'entryId'>[]>()
      : [];
    const sent = new Set(waiting.map((r) => String(r.entryId)));
    return others
      .filter((o) => released.includes(o) || sent.has(String(o._id)))
      .map((o) => o._id);
  }

  /** Title and author iDs of revisions that are not hidden. */
  async visiblePapers(
    ids: Types.ObjectId[],
  ): Promise<Map<string, { title: string; authorOrcids: string[] }>> {
    if (!ids.length) return new Map();
    const rows = await this.revisions
      .find(
        { _id: { $in: ids }, hidden: { $exists: false } },
        { 'publication.title': 1, 'publication.authorOrcids': 1 },
      )
      .limit(ids.length)
      .maxTimeMS(this.ms)
      .lean<Revision[]>();
    return new Map(
      rows.map((r) => [
        String(r._id),
        { title: r.publication?.title ?? '', authorOrcids: authorOrcidsOf(r.publication) },
      ]),
    );
  }

  /**
   * The score of each listed revision. A revision stored without section counts is counted from its
   * content. `held` is a revision whose content the caller already has.
   */
  async scores(
    revisions: Pick<Revision, '_id' | 'score'>[],
    held?: Pick<Revision, '_id' | 'content'>,
  ): Promise<(revision: Pick<Revision, '_id' | 'score'>) => ScoreDto> {
    const bare = revisions.filter((r) => !isCurrent(r.score));
    const missing = bare.filter((r) => !held?._id.equals(r._id));
    const rows: Pick<Revision, '_id' | 'content'>[] = missing.length
      ? await this.revisions
          .find({ _id: { $in: missing.map((r) => r._id) } }, { content: 1 })
          .limit(missing.length)
          .maxTimeMS(this.ms)
          .lean<Revision[]>()
      : [];
    if (held && missing.length < bare.length) rows.push(held);
    const counted = new Map(rows.map((r) => [String(r._id), computeScore(r.content)]));
    return (r) => counted.get(String(r._id)) ?? r.score;
  }
}
