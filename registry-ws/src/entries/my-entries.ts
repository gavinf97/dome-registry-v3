import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, REVISION_MODEL } from '../models';
import type { Entry, Revision } from '../models';
import { Actor, can } from '../permissions/permissions';
import { JournalDirectory } from '../seams';
import { authorshipAt } from './authorship';
import type { Authorship } from './authorship';
import type { MyEntriesDto } from './dto/inputs';
import type { MyEntryPageDto, PublicStatus } from './dto/views';
import { EntryStore } from './entry-store';
import { statusOf, summaryView } from './entry-views';
import { idOf } from './writer-tools';

type Row = Entry & { current: Revision; working?: Revision; authorship: Authorship };

/** What the list shows for an entry: the open copy when there is one, else the published version. */
function shownStatus(row: Row): PublicStatus {
  if (row.withdrawn || !row.working) return statusOf(row, row.current);
  return statusOf({ ...row, publishedRevisionId: null }, row.working);
}

const STATUS: PipelineStage.Set['$set'] = {
  status: {
    $cond: [
      { $ifNull: ['$withdrawn', false] },
      'withdrawn',
      { $ifNull: ['$working.state', 'published'] },
    ],
  },
};

@Injectable()
export class MyEntries {
  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    private readonly store: EntryStore,
    private readonly journals: JournalDirectory,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(actor: Actor, query: MyEntriesDto): Promise<MyEntryPageDto> {
    const own = { ownerId: actor.accountId, journalId: null, locked: false, sent: false };
    if (!can(actor, 'entry.readUnpublished', own))
      throw new ForbiddenException('This account cannot use this list.');
    const [result] = await this.entries
      .aggregate<{ items: Row[]; total: { n: number }[] }>([
        {
          $match: {
            ownerId: idOf(actor),
            purgedAt: { $exists: false },
            $or: [
              { publishedRevisionId: { $type: 'objectId' } },
              { workingRevisionId: { $type: 'objectId' } },
            ],
          },
        },
        this.lookup('workingRevisionId', 'working'),
        { $unwind: { path: '$working', preserveNullAndEmptyArrays: true } },
        {
          $set: {
            ...STATUS,
            currentId: { $ifNull: ['$workingRevisionId', '$publishedRevisionId'] },
          },
        },
        ...(query.state ? [{ $match: { status: query.state } }] : []),
        {
          $facet: {
            items: [
              { $sort: { updatedAt: -1, _id: -1 } },
              { $skip: query.skip },
              { $limit: query.limit },
              this.lookup('currentId', 'current'),
              { $unwind: '$current' },
              { $set: { authorship: authorshipAt('current') } },
              {
                $project: {
                  'working.content': 0,
                  'working.details': 0,
                  'working.provenance': 0,
                  'current.content': 0,
                  'current.details': 0,
                  'current.provenance': 0,
                },
              },
            ],
            total: [{ $count: 'n' }],
          },
        },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    const rows = result?.items ?? [];
    const scores = await this.store.scores(rows.map((r) => r.current));
    const names = await this.journals.names([...new Set(rows.flatMap((r) => r.journalId ?? []))]);
    return {
      items: rows.map((row) => ({
        ...summaryView(
          {
            entry: row,
            revision: row.current,
            score: scores(row.current),
            authorship: row.authorship,
          },
          row.journalId
            ? { id: row.journalId, name: names.get(row.journalId) ?? row.journalId }
            : undefined,
        ),
        status: shownStatus(row),
        rev: row.working ? row.working.rev : row.publishedVersions,
        owned: true as const,
      })),
      total: result?.total[0]?.n ?? 0,
      skip: query.skip,
      limit: query.limit,
    };
  }

  private lookup(localField: string, as: string): PipelineStage.Lookup {
    return {
      $lookup: { from: this.revisions.collection.name, localField, foreignField: '_id', as },
    };
  }
}
