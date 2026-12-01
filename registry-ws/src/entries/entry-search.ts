import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL } from '../models';
import type { Entry } from '../models';
import { DOME_FIELD_PATHS } from '../scoring/fields';
import { JournalDirectory, People } from '../seams';
import { AUTHORSHIPS, authorshipAt } from './authorship';
import type { Authorship } from './authorship';
import type { ListEntriesDto } from './dto/inputs';
import type { EntryPageDto, YearRangeDto } from './dto/views';
import { EntryStore } from './entry-store';
import { summaryView } from './entry-views';
import { markedBy } from './marks';
import { PublicRow, publicEntries } from './public-entries';
import { PublicIndex } from './public-index';
import {
  FOUR_DIGITS,
  newestYear,
  OLDEST_YEAR,
  SEARCHED_PUBLICATION,
  searchRows,
  termsOf,
} from './public-rows';
import type { Found } from './public-rows';
import { escapeRegex } from './text';

const SEARCHED = [
  'shortid',
  ...SEARCHED_PUBLICATION.map((f) => `revision.publication.${f}`),
  ...DOME_FIELD_PATHS.map((p) => `revision.content.${p.replace('/', '.')}`),
];

const HIGHEST = { 'revision.score.total': -1, 'revision.publishedAt': -1, _id: -1 } as const;
/** A missing date or score comes before every other, as it does in public-rows.ts. */
const SORTS: Record<ListEntriesDto['sort'], Record<string, 1 | -1>> = {
  newest: { 'revision.publishedAt': -1, _id: -1 },
  oldest: { 'revision.publishedAt': 1, _id: 1 },
  score_high: HIGHEST,
  score_low: { 'revision.score.total': 1, 'revision.publishedAt': -1, _id: -1 },
  score: HIGHEST,
  title: { titleKey: 1, _id: 1 },
};

/** Every word must appear somewhere in the entry. The text is escaped before use. */
export function textFilter(q: string | undefined): PipelineStage.Match['$match'] {
  const terms = termsOf(q);
  if (!terms.length) return {};
  return {
    $and: terms.map((term) => ({
      $or: SEARCHED.map((path) => ({ [path]: { $regex: escapeRegex(term), $options: 'i' } })),
    })),
  };
}

const YEAR = 'revision.publication.year';

/** Years are stored as text, so a range also asks for four digits. */
function yearFilter({ year, yearFrom, yearTo }: ListEntriesDto): PipelineStage.Match[] {
  if (!year && !yearFrom && !yearTo) return [];
  const range = {
    $regex: FOUR_DIGITS,
    ...(yearFrom ? { $gte: yearFrom } : {}),
    ...(yearTo ? { $lte: yearTo } : {}),
    ...(year ? { $eq: year } : {}),
  };
  return [{ $match: { [YEAR]: range } }];
}

interface SearchResult {
  items: (PublicRow & { authorship: Authorship })[];
  total: { n: number }[];
  journals: { _id: string; count: number }[];
  years: { _id: string; count: number }[];
  authorship: { _id: Authorship; count: number }[];
}

@Injectable()
export class EntrySearch {
  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    private readonly store: EntryStore,
    private readonly index: PublicIndex,
    private readonly journals: JournalDirectory,
    private readonly people: People,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(query: ListEntriesDto): Promise<EntryPageDto> {
    const rows = await this.index.current();
    const found = rows ? searchRows(rows, query) : await this.fromDatabase(query);
    const [names, people] = await Promise.all([
      this.journals.names([
        ...new Set([
          ...found.items.flatMap((item) => item.journalId ?? []),
          ...found.journals.map((j) => j.id),
        ]),
      ]),
      this.people.publicNames(found.items.map((item) => markedBy(item.source.entry.flag))),
    ]);
    const ref = (id: string | null): { id: string; name: string } | undefined =>
      id ? { id, name: names.get(id) ?? id } : undefined;
    return {
      items: found.items.map((item) => summaryView(item.source, people, ref(item.journalId))),
      total: found.total,
      skip: query.skip,
      limit: query.limit,
      facets: {
        journals: found.journals.map(({ id, count }) => ({
          id,
          name: names.get(id) ?? id,
          count,
        })),
        years: found.years,
        authorship: found.authorship,
        yearRange: found.yearRange,
      },
    };
  }

  /** Used until the index is loaded, and when there are too many entries to hold. */
  async fromDatabase(query: ListEntriesDto): Promise<Found> {
    const [result, yearRange] = await Promise.all([this.run(query), this.yearRange()]);
    const scores = await this.store.scores(result.items.map((row) => row.revision));
    const kinds = new Map(result.authorship.map((a) => [a._id, a.count]));
    return {
      items: result.items.map((row) => ({
        journalId: row.journalId,
        source: {
          entry: row,
          revision: row.revision,
          score: scores(row.revision),
          authorship: row.authorship,
        },
      })),
      total: result.total[0]?.n ?? 0,
      journals: result.journals.map((j) => ({ id: j._id, count: j.count })),
      years: result.years.map((y) => ({ year: y._id, count: y.count })),
      authorship: Object.fromEntries(
        AUTHORSHIPS.map((a) => [a, kinds.get(a) ?? 0]),
      ) as Found['authorship'],
      yearRange,
    };
  }

  private async run(query: ListEntriesDto): Promise<SearchResult> {
    const filters: PipelineStage.Match['$match'] = textFilter(query.q);
    if (query.minScore) filters['revision.score.total'] = { $gte: query.minScore };
    const entryMatch: PipelineStage.Match['$match'] = {};
    if (query.journal) entryMatch.journalId = query.journal;
    // Each filter is left out of its own counts, so that the other choices still show a number.
    const byYear: PipelineStage.FacetPipelineStage[] = yearFilter(query);
    const byAuthorship: PipelineStage.FacetPipelineStage[] = query.authorship
      ? [{ $match: { authorship: query.authorship } }]
      : [];
    const both = [...byYear, ...byAuthorship];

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
        { $addFields: { authorship: authorshipAt('revision') } },
        { $project: PROJECTION },
        {
          $facet: {
            items: [
              ...both,
              { $sort: SORTS[query.sort] },
              { $skip: query.skip },
              { $limit: query.limit },
            ],
            total: [...both, { $count: 'n' }],
            journals: [...both, ...count('journalId', { count: -1, _id: 1 })],
            years: [...byAuthorship, ...count(YEAR, { _id: -1 })],
            authorship: [...byYear, ...count('authorship', { _id: 1 })],
          },
        },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    return result ?? { items: [], total: [], journals: [], years: [], authorship: [] };
  }

  /** The ends of the year filter. Text such as "Under review" and impossible years are left out. */
  private async yearRange(): Promise<YearRangeDto | null> {
    const [range] = await this.entries
      .aggregate<YearRangeDto>([
        ...publicEntries(),
        { $match: { [YEAR]: { $regex: FOUR_DIGITS, $gte: OLDEST_YEAR, $lte: newestYear() } } },
        { $group: { _id: null, from: { $min: `$${YEAR}` }, to: { $max: `$${YEAR}` } } },
        { $project: { _id: 0, from: 1, to: 1 } },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    return range ?? null;
  }
}

const PROJECTION = {
  shortid: 1,
  journalId: 1,
  isAiGenerated: 1,
  authorship: 1,
  publishedVersions: 1,
  flag: 1,
  titleKey: { $toLower: '$revision.publication.title' },
  'revision._id': 1,
  'revision.publication': 1,
  'revision.score': 1,
  'revision.publishedAt': 1,
  'revision.updatedAt': 1,
  'revision.versionNumber': 1,
} as const;
