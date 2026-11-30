import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { publicEntries } from '../entries/public-entries';
import type { PublicRow } from '../entries/public-entries';
import { escapeRegex } from '../entries/text';
import { ENTRY_MODEL } from '../models';
import type { Entry } from '../models';
import { DOME_FIELD_PATHS } from '../scoring/fields';
import { SCORE_MAX } from '../scoring/score';
import type { LegacyQuery } from './legacy-query';
import { legacyDetail, legacyLatestRow, legacyListRow, legacyMarkup } from './legacy-shapes';

const PUBLICATION = 'revision.publication';
const ALL_FIELDS = [
  ...['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'pmcid', 'tags'].map(
    (f) => `${PUBLICATION}.${f}`,
  ),
  ...DOME_FIELD_PATHS.map((p) => `revision.content.${p.replace('/', '.')}`),
];
const FILTER_FIELDS: Record<LegacyQuery['filter'], string[]> = {
  all: ALL_FIELDS,
  title: [`${PUBLICATION}.title`],
  authors: [`${PUBLICATION}.authors`],
  publication: [`${PUBLICATION}.journal`],
  tags: [`${PUBLICATION}.tags`],
};
const SORT_PATHS: Record<LegacyQuery['sort'], string> = {
  'publication.year': `${PUBLICATION}.year`,
  'publication.title': `${PUBLICATION}.title`,
  'publication.authors': `${PUBLICATION}.authors`,
  score: 'listScore',
  _id: 'oldId',
};

/** The values the old list sorted by. */
const SORT_KEYS: PipelineStage.AddFields = {
  $addFields: {
    oldId: { $ifNull: ['$legacy.v1Id', { $toString: '$_id' }] },
    listScore: {
      $cond: [
        { $eq: ['$revision.versionNumber', 1] },
        { $ifNull: ['$legacy.listScore', { $divide: ['$revision.score.total', SCORE_MAX] }] },
        { $divide: ['$revision.score.total', SCORE_MAX] },
      ],
    },
  },
};

const PROJECTION: PipelineStage.Project = {
  $project: {
    shortid: 1,
    uuid: 1,
    isAiGenerated: 1,
    createdAt: 1,
    'legacy.v1Id': 1,
    'legacy.score': 1,
    'legacy.listScore': 1,
    'legacy.created': 1,
    'legacy.updated': 1,
    'revision.publication': 1,
    'revision.content': 1,
    'revision.versionNumber': 1,
    'revision.publishedAt': 1,
    'revision.updatedAt': 1,
  },
};

type Shape = Record<string, unknown>;

/** Read only. Published entries only, in the shapes the first Registry returned. */
@Injectable()
export class LegacyService {
  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(query: LegacyQuery): Promise<Shape[]> {
    // The old route returned a person's own private entries here. Those are no longer offered.
    if (!query.public || query.limit === 0) return [];
    const direction = query.asc ? 1 : -1;
    const rows = await this.rows([
      ...publicEntries({ isAiGenerated: query.isAiGenerated ? true : { $ne: true } }),
      { $match: this.textMatch(query) },
      SORT_KEYS,
      {
        $sort: {
          [SORT_PATHS[query.sort]]: direction,
          ...(query.sort === '_id' ? {} : { oldId: -1 }),
        },
      },
      { $skip: query.skip },
      { $limit: query.limit },
    ]);
    return rows.map((row) => legacyListRow(row, query));
  }

  async latest(): Promise<Shape[]> {
    const rows = await this.rows([
      ...publicEntries(),
      SORT_KEYS,
      { $sort: { [`${PUBLICATION}.year`]: -1, oldId: -1 } },
      { $limit: 10 },
    ]);
    if (!rows.length) throw new NotFoundException('No reviews found');
    return rows.map(legacyLatestRow);
  }

  async total(): Promise<number> {
    const [count] = await this.entries
      .aggregate<{ n: number }>([...publicEntries(), { $count: 'n' }])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    return count?.n ?? 0;
  }

  async byShortid(shortid: string): Promise<Shape> {
    return legacyDetail(await this.one(publicEntries({ shortid })));
  }

  async byPmid(pmid: string): Promise<Shape> {
    return legacyDetail(
      await this.one([
        ...publicEntries(),
        { $match: { [`${PUBLICATION}.pmid`]: pmid } },
        SORT_KEYS,
        { $sort: { oldId: 1 } },
      ]),
    );
  }

  async markup(shortid: string): Promise<Shape> {
    return legacyMarkup(await this.one(publicEntries({ shortid })));
  }

  /** Text of spaces only matches every entry, because clients use it to ask for all of them. */
  private textMatch(query: LegacyQuery): PipelineStage.Match['$match'] {
    if (query.text.trim() === '') return {};
    const pattern = { $regex: escapeRegex(query.text), $options: 'i' };
    return { $or: FILTER_FIELDS[query.filter].map((path) => ({ [path]: pattern })) };
  }

  private async one(stages: PipelineStage[]): Promise<PublicRow> {
    const [row] = await this.rows([...stages, { $limit: 1 }]);
    if (!row) throw new NotFoundException('Not found');
    return row;
  }

  private rows(stages: PipelineStage[]): Promise<PublicRow[]> {
    return this.entries
      .aggregate<PublicRow>([...stages, PROJECTION])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs })
      .exec();
  }
}
