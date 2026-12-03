import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, FilterQuery, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, Entry, REVISION_MODEL, Revision } from '../models';
import { Actor } from '../permissions/permissions';
import { computeScore } from '../scoring/score';
import { JournalDirectory, People } from '../seams';
import { PUBLIC_STATUSES } from '../entries/dto/views';
import type { PublicStatus } from '../entries/dto/views';
import { authorshipOf } from '../entries/authorship';
import { doiUrl } from '../entries/doi';
import { flagView, markedBy } from '../entries/marks';
import { publicStateAt } from '../entries/public-state';
import { QueueItemDto, QueuePageDto, QueueQueryDto } from './dto';
import { HEAD_FIELDS, scopeFilter } from './scope';

const DAY_MS = 86_400_000;
const IDENTIFIERS = ['doi', 'pmid', 'pmcid'] as const;
const DRAFTED = ['copilot', 'agent_skill'];
const DUPLICATE_LIMIT = 5000;

/** The admin list asks for more than the queue offers. */
export type QueueFilters = QueueQueryDto & { owner?: string; flagged?: boolean };

interface Row {
  _id: Types.ObjectId;
  status: PublicStatus;
  aiAnswers: number;
}
type PageEntry = Pick<
  Entry,
  | '_id'
  | 'shortid'
  | 'ownerId'
  | 'journalId'
  | 'assignedTo'
  | 'withdrawalRequested'
  | 'flag'
  | 'publishedRevisionId'
  | 'workingRevisionId'
  | 'isAiGenerated'
  | 'legacy'
  | 'normalised'
  | 'updatedAt'
>;

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

@Injectable()
export class QueueService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    private readonly people: People,
    private readonly journals: JournalDirectory,
  ) {}

  async list(actor: Actor, query: QueueFilters): Promise<QueuePageDto> {
    const { skip, limit } = query;
    const [result] = await this.entries
      .aggregate<{
        rows: Row[];
        total: { n: number }[];
        counts: { _id: string; n: number }[];
        removals: { n: number }[];
        flags: { n: number }[];
      }>(await this.pipeline(actor, query))
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });

    const counts: Record<string, number> = Object.fromEntries(PUBLIC_STATUSES.map((s) => [s, 0]));
    for (const { _id, n } of result?.counts ?? []) counts[_id] = n;
    counts.removal_requested = result?.removals[0]?.n ?? 0;
    counts.flagged = result?.flags[0]?.n ?? 0;
    return {
      items: await this.items(actor, result?.rows ?? []),
      total: result?.total[0]?.n ?? 0,
      skip,
      limit,
      counts,
    };
  }

  private async pipeline(actor: Actor, query: QueueFilters): Promise<PipelineStage[]> {
    const where: FilterQuery<Entry>[] = [
      scopeFilter(actor),
      { purgedAt: { $exists: false } },
      { $or: [{ workingRevisionId: { $ne: null } }, { publishedRevisionId: { $ne: null } }] },
    ];
    if (query.journal !== undefined)
      where.push({ journalId: query.journal === 'none' ? null : query.journal });
    if (query.assigned === 'me') where.push({ assignedTo: new Types.ObjectId(actor.accountId) });
    if (query.assigned === 'none') where.push({ assignedTo: { $exists: false } });
    if (query.owner !== undefined) where.push({ ownerId: new Types.ObjectId(query.owner) });
    const after: Record<string, unknown>[] = [];
    if (query.duplicate !== undefined) {
      // A shared identifier now, or the mark stored when it was sent. Decision 0009.
      const marked = [...(await this.sharedIdentifiers(actor)), { 'shown.marked': true }];
      after.push(query.duplicate ? { $or: marked } : { $nor: marked });
    }
    if (query.ai === true)
      after.push({ $or: [{ isAiGenerated: true }, { aiAnswers: { $gt: 0 } }] });
    if (query.ai === false) after.push({ isAiGenerated: { $ne: true }, aiAnswers: 0 });
    if (query.q) {
      const like = { $regex: escapeRegex(query.q), $options: 'i' };
      after.push({ $or: [{ 'shown.title': like }, { 'shown.doi': like }, { shortid: query.q }] });
    }

    const requested = { withdrawalRequested: { $exists: true } };
    const inState: Record<string, unknown> =
      query.state === 'all'
        ? {}
        : query.state === 'waiting'
          ? { $or: [{ status: 'submitted' }, requested] }
          : query.state === 'removal_requested'
            ? requested
            : { status: query.state };
    const flagged = { flag: { $type: 'object' } };
    const state =
      query.flagged === undefined
        ? inState
        : { $and: [inState, query.flagged ? flagged : { $nor: [flagged] }] };
    const order: Record<string, 1 | -1> = {
      waiting: { since: 1 as const },
      newest: { updatedAt: -1 as const },
      score: { 'shown.score': -1 as const },
      title: { sortTitle: 1 as const },
    }[query.sort];

    return [
      { $match: { $and: where } },
      {
        $lookup: {
          from: this.revisions.collection.name,
          let: { id: { $ifNull: ['$workingRevisionId', '$publishedRevisionId'] } },
          pipeline: [
            { $match: { $expr: { $eq: ['$_id', '$$id'] } } },
            {
              $project: {
                state: 1,
                submittedAt: 1,
                title: text('$publication.title'),
                doi: text('$publication.doi'),
                score: number('$score.total'),
                aiAnswers: countDrafted,
                marked: isMarked,
              },
            },
          ],
          as: 'shown',
        },
      },
      { $addFields: { shown: { $arrayElemAt: ['$shown', 0] } } },
      {
        $addFields: {
          status: publicStateAt('shown'),
          aiAnswers: { $ifNull: ['$shown.aiAnswers', 0] },
          sortTitle: { $toLower: '$shown.title' },
          since: {
            $ifNull: ['$shown.submittedAt', { $ifNull: ['$withdrawalRequested.at', '$updatedAt'] }],
          },
        },
      },
      ...(after.length ? [{ $match: { $and: after } }] : []),
      {
        $facet: {
          counts: [{ $group: { _id: '$status', n: { $sum: 1 } } }],
          removals: [{ $match: requested }, { $count: 'n' }],
          flags: [{ $match: flagged }, { $count: 'n' }],
          total: [{ $match: state }, { $count: 'n' }],
          rows: [
            { $match: state },
            { $sort: { ...order, _id: 1 } },
            { $skip: query.skip },
            { $limit: query.limit },
            { $project: { status: 1, aiAnswers: 1 } },
          ],
        },
      },
    ];
  }

  /**
   * Entries that count as possible duplicates: public ones, and those this person reviews. A draft
   * in another journal is left out, so the count does not reveal it.
   */
  private comparable(actor: Actor): FilterQuery<Entry> {
    return {
      $and: [
        { purgedAt: { $exists: false } },
        {
          $or: [
            { publishedRevisionId: { $ne: null }, withdrawn: { $exists: false } },
            {
              $and: [
                scopeFilter(actor),
                {
                  $or: [
                    { workingRevisionId: { $ne: null } },
                    { publishedRevisionId: { $ne: null } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
  }

  private async sharedIdentifiers(actor: Actor): Promise<FilterQuery<Entry>[]> {
    const filters = await Promise.all(
      IDENTIFIERS.map(async (name) => {
        const path = `normalised.${name}`;
        const groups = await this.entries
          .aggregate<{ _id: string }>([
            {
              $match: { $and: [this.comparable(actor), { [path]: { $type: 'string', $ne: '' } }] },
            },
            { $group: { _id: `$${path}`, n: { $sum: 1 } } },
            { $match: { n: { $gt: 1 } } },
            { $limit: DUPLICATE_LIMIT },
            { $project: { _id: 1 } },
          ])
          .option({ maxTimeMS: this.config.mongo.maxTimeMs });
        return { [path]: { $in: groups.map((group) => group._id) } };
      }),
    );
    return filters;
  }

  /**
   * Other entries for the same paper that this person may see: those sharing an identifier now,
   * and those stored on the submitted copy when it was sent.
   */
  private async duplicateLinks(
    actor: Actor,
    page: PageEntry[],
    stored: (entry: PageEntry) => Types.ObjectId[],
  ): Promise<(entry: PageEntry) => { id: string }[]> {
    const or: FilterQuery<Entry>[] = IDENTIFIERS.flatMap((name) => {
      const values = page.flatMap((entry) => {
        const value = entry.normalised?.[name];
        return typeof value === 'string' && value ? [value] : [];
      });
      return values.length ? [{ [`normalised.${name}`]: { $in: values } }] : [];
    });
    const marked = page.flatMap(stored);
    if (marked.length) or.push({ _id: { $in: marked } });
    if (or.length === 0) return () => [];
    const matches = await this.entries
      .find({ $and: [this.comparable(actor), { $or: or }] }, { shortid: 1, normalised: 1 })
      .sort({ createdAt: 1, _id: 1 })
      .limit(DUPLICATE_LIMIT)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Pick<Entry, '_id' | 'shortid' | 'normalised'>[]>();
    return (entry) => {
      const kept = new Set(stored(entry).map(String));
      return matches
        .filter(
          (other) =>
            String(other._id) !== String(entry._id) &&
            (kept.has(String(other._id)) ||
              IDENTIFIERS.some(
                (name) =>
                  entry.normalised?.[name] && other.normalised?.[name] === entry.normalised[name],
              )),
        )
        .map((other) => ({ id: other.shortid }));
    };
  }

  private async items(actor: Actor, rows: Row[]): Promise<QueueItemDto[]> {
    if (rows.length === 0) return [];
    const { maxTimeMs } = this.config.mongo;
    // The scope is applied again here. A row that moved out of it in between is left out.
    const page = await this.entries
      .find(
        { $and: [{ _id: { $in: rows.map((row) => row._id) } }, scopeFilter(actor)] },
        { ...HEAD_FIELDS, isAiGenerated: 1, 'legacy.journalText': 1, normalised: 1, updatedAt: 1 },
      )
      .limit(rows.length)
      .maxTimeMS(maxTimeMs)
      .lean<PageEntry[]>();
    const revisionIds = page.flatMap((entry) =>
      [entry.workingRevisionId, entry.publishedRevisionId].filter((id) => id !== null),
    );
    const revisions = await this.revisions
      .find(
        { _id: { $in: revisionIds } },
        {
          publication: 1,
          content: 1,
          provenance: 1,
          createdBy: 1,
          submittedAt: 1,
          publishedAt: 1,
          updatedAt: 1,
          versionNumber: 1,
          state: 1,
          possibleDuplicateOf: 1,
          submitterIsAuthor: 1,
        },
      )
      .limit(revisionIds.length)
      .maxTimeMS(maxTimeMs)
      .lean<Revision[]>();
    const byId = new Map(revisions.map((revision) => [String(revision._id), revision]));
    const submitterId = (entry: PageEntry) =>
      entry.ownerId ?? byId.get(String(entry.workingRevisionId))?.createdBy ?? null;
    /** The submitted copy, which holds the mark made when it was sent. */
    const sent = (entry: PageEntry) => {
      const working = byId.get(String(entry.workingRevisionId));
      return working?.state === 'submitted' ? working : undefined;
    };
    const stored = (entry: PageEntry) => sent(entry)?.possibleDuplicateOf ?? [];

    const [names, journals, duplicates] = await Promise.all([
      this.people.publicNames(
        page.flatMap((entry) => [submitterId(entry), entry.assignedTo, markedBy(entry.flag)]),
      ),
      this.journals.names([
        ...new Set(page.flatMap((entry) => (entry.journalId ? [entry.journalId] : []))),
      ]),
      this.duplicateLinks(actor, page, stored),
    ]);
    const now = Date.now();
    const person = (id: Types.ObjectId | null | undefined) =>
      id ? (names.get(String(id)) ?? null) : null;

    return rows.flatMap((row): QueueItemDto[] => {
      const entry = page.find((candidate) => String(candidate._id) === String(row._id));
      if (!entry) return [];
      const published = byId.get(String(entry.publishedRevisionId));
      const shown = byId.get(String(entry.workingRevisionId)) ?? published;
      const publication = shown?.publication;
      const journalName = entry.journalId ? journals.get(entry.journalId) : undefined;
      const submittedAt = row.status === 'submitted' ? (shown?.submittedAt ?? null) : null;
      const assignedTo = person(entry.assignedTo);
      const flag = flagView(entry.flag);
      const link = doiUrl(str(publication?.doi));
      const duplicateOf = duplicates(entry);
      const marked = stored(entry).length > 0;
      return [
        {
          id: entry.shortid,
          title: str(publication?.title),
          authors: str(publication?.authors),
          journal: journalName ?? str(publication?.journal),
          ...(entry.journalId
            ? {
                journalRef: { id: entry.journalId, name: journalName ?? str(publication?.journal) },
              }
            : {}),
          year: str(publication?.year),
          doi: str(publication?.doi),
          ...(link ? { doiUrl: link } : {}),
          score: computeScore(shown?.content),
          isAiGenerated: entry.isAiGenerated ?? null,
          authorship: authorshipOf(entry, shown ?? { provenance: {} }),
          publishedAt: published?.publishedAt ?? null,
          updatedAt: shown?.updatedAt ?? entry.updatedAt,
          version: published?.versionNumber ?? 0,
          status: row.status,
          submittedAt,
          waitingDays: submittedAt
            ? Math.max(0, Math.floor((now - submittedAt.getTime()) / DAY_MS))
            : 0,
          submitter: person(submitterId(entry)),
          ...(assignedTo ? { assignedTo } : {}),
          duplicates: duplicateOf.length,
          duplicateOf,
          possibleDuplicate: marked,
          ...(marked ? { submitterIsAuthor: sent(entry)?.submitterIsAuthor === true } : {}),
          aiAnswers: row.aiAnswers,
          ...(entry.withdrawalRequested
            ? { removalRequested: { reason: str(entry.withdrawalRequested.reason) } }
            : {}),
          ...(flag ? { flag } : {}),
        },
      ];
    });
  }
}

/** A field as text, and empty when the stored value is something else. */
function text(path: string) {
  return { $cond: [{ $eq: [{ $type: path }, 'string'] }, path, ''] };
}

function number(path: string) {
  return { $cond: [{ $in: [{ $type: path }, ['int', 'long', 'double']] }, path, 0] };
}

/** The submitted copy was marked as a possible duplicate when it was sent. */
const isMarked = {
  $and: [
    { $eq: ['$state', 'submitted'] },
    { $eq: [{ $type: '$possibleDuplicateOf' }, 'array'] },
    { $gt: [{ $size: { $ifNull: ['$possibleDuplicateOf', []] } }, 0] },
  ],
};

const countDrafted = {
  $cond: [
    { $eq: [{ $type: '$provenance' }, 'object'] },
    {
      $size: {
        $filter: {
          input: { $objectToArray: '$provenance' },
          cond: { $in: ['$$this.v.source', DRAFTED] },
        },
      },
    },
    0,
  ],
};
