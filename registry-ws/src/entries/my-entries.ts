import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, REVISION_MODEL } from '../models';
import type { Entry, Revision } from '../models';
import { Actor, can } from '../permissions/permissions';
import { JournalDirectory, People } from '../seams';
import { authorshipAt } from './authorship';
import type { Authorship } from './authorship';
import type { MyEntriesDto } from './dto/inputs';
import type { MyEntryPageDto } from './dto/views';
import { EntryStore } from './entry-store';
import { summaryView } from './entry-views';
import { markedBy } from './marks';
import { publicState, publicStateAt } from './public-state';
import { idOf } from './writer-tools';

type Row = Entry & { current: Revision; working?: Revision; authorship: Authorship };

@Injectable()
export class MyEntries {
  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    private readonly store: EntryStore,
    private readonly journals: JournalDirectory,
    private readonly people: People,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(actor: Actor, query: MyEntriesDto): Promise<MyEntryPageDto> {
    const own = { ownerId: actor.accountId, journalId: null, locked: false, sent: false };
    if (!can(actor, 'entry.readUnpublished', own))
      throw new ForbiddenException('This account cannot use this list.');
    return this.ownedBy(idOf(actor), query);
  }

  /** The entries of one account. The caller has checked that the reader may see them all. */
  async ownedBy(
    ownerId: Types.ObjectId,
    query: Pick<MyEntriesDto, 'state' | 'skip' | 'limit'>,
  ): Promise<MyEntryPageDto> {
    const [result] = await this.entries
      .aggregate<{ items: Row[]; total: { n: number }[] }>([
        {
          $match: {
            ownerId,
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
            status: publicStateAt('working'),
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
    const [names, people] = await Promise.all([
      this.journals.names([...new Set(rows.flatMap((r) => r.journalId ?? []))]),
      this.people.publicNames(rows.map((r) => markedBy(r.flag))),
    ]);
    return {
      items: rows.map((row) => ({
        ...summaryView(
          {
            entry: row,
            revision: row.current,
            score: scores(row.current),
            authorship: row.authorship,
          },
          people,
          row.journalId
            ? { id: row.journalId, name: names.get(row.journalId) ?? row.journalId }
            : undefined,
        ),
        status: publicState(row, row.working),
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
