import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL } from '../models';
import type { Entry } from '../models';
import { DOME_FIELD_PATHS } from '../scoring/fields';
import { JournalDirectory } from '../seams';
import type { ListEntriesDto } from './dto/inputs';
import type { EntryPageDto, FacetsDto } from './dto/views';
import { EntryStore } from './entry-store';
import { summaryView } from './entry-views';
import { PublicRow, publicEntries } from './public-entries';
import { escapeRegex } from './text';

const MAX_TERMS = 8;
const SEARCHED = [
  'shortid',
  ...['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'pmcid', 'tags'].map(
    (f) => `revision.publication.${f}`,
  ),
  ...DOME_FIELD_PATHS.map((p) => `revision.content.${p.replace('/', '.')}`),
];

const SORTS: Record<ListEntriesDto['sort'], Record<string, 1 | -1>> = {
  newest: { 'revision.publishedAt': -1, _id: -1 },
  score: { 'revision.score.total': -1, 'revision.publishedAt': -1, _id: -1 },
  title: { titleKey: 1, _id: 1 },
};

/** Every word must appear somewhere in the entry. The text is escaped before use. */
export function textFilter(q: string | undefined): PipelineStage.Match['$match'] {
  const terms = (q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, MAX_TERMS);
  if (!terms.length) return {};
  return {
    $and: terms.map((term) => ({
      $or: SEARCHED.map((path) => ({ [path]: { $regex: escapeRegex(term), $options: 'i' } })),
    })),
  };
}

interface SearchResult {
  items: PublicRow[];
  total: { n: number }[];
  journals: { _id: string; count: number }[];
  years: { _id: string; count: number }[];
}

@Injectable()
export class EntrySearch {
  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    private readonly store: EntryStore,
    private readonly journals: JournalDirectory,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(query: ListEntriesDto): Promise<EntryPageDto> {
    const result = await this.run(query);
    const scores = await this.store.scores(result.items.map((row) => row.revision));
    const names = await this.journals.names([
      ...new Set([
        ...result.items.flatMap((row) => row.journalId ?? []),
        ...result.journals.map((j) => j._id),
      ]),
    ]);
    const ref = (id: string | null): { id: string; name: string } | undefined =>
      id ? { id, name: names.get(id) ?? id } : undefined;
    return {
      items: result.items.map((row) =>
        summaryView(
          { entry: row, revision: row.revision, score: scores(row.revision) },
          ref(row.journalId),
        ),
      ),
      total: result.total[0]?.n ?? 0,
      skip: query.skip,
      limit: query.limit,
      facets: this.facets(result, names),
    };
  }

  private facets(result: SearchResult, names: Map<string, string>): FacetsDto {
    return {
      journals: result.journals.map((j) => ({
        id: j._id,
        name: names.get(j._id) ?? j._id,
        count: j.count,
      })),
      years: result.years.map((y) => ({ year: y._id, count: y.count })),
    };
  }

  private async run(query: ListEntriesDto): Promise<SearchResult> {
    const filters: PipelineStage.Match['$match'] = textFilter(query.q);
    if (query.year) filters['revision.publication.year'] = query.year;
    if (query.minScore) filters['revision.score.total'] = { $gte: query.minScore };
    const entryMatch: PipelineStage.Match['$match'] = {};
    if (query.journal) entryMatch.journalId = query.journal;
    if (query.ai !== undefined) entryMatch.isAiGenerated = query.ai ? true : { $ne: true };

    const count = (
      path: string,
      sort: Record<string, 1 | -1>,
    ): PipelineStage.FacetPipelineStage[] => [
      { $match: { [path]: { $nin: [null, ''] } } },
      { $group: { _id: `$${path}`, count: { $sum: 1 } } },
      { $sort: sort },
      { $limit: 200 },
    ];
    const [result] = await this.entries
      .aggregate<SearchResult>([
        ...publicEntries(entryMatch),
        { $match: filters },
        { $project: PROJECTION },
        {
          $facet: {
            items: [{ $sort: SORTS[query.sort] }, { $skip: query.skip }, { $limit: query.limit }],
            total: [{ $count: 'n' }],
            journals: count('journalId', { count: -1, _id: 1 }),
            years: count('revision.publication.year', { _id: -1 }),
          },
        },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    return result ?? { items: [], total: [], journals: [], years: [] };
  }
}

const PROJECTION = {
  shortid: 1,
  journalId: 1,
  isAiGenerated: 1,
  publishedVersions: 1,
  titleKey: { $toLower: '$revision.publication.title' },
  'revision._id': 1,
  'revision.publication': 1,
  'revision.score': 1,
  'revision.publishedAt': 1,
  'revision.updatedAt': 1,
  'revision.versionNumber': 1,
} as const;
