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
  sortOf,
} from './public-rows';
import type { Found, SearchedText } from './public-rows';
import { ANSWER_RANK, RANK, readSearch } from './search-terms';
import type { IdentifierSearch, Pattern, Search, WordSearch } from './search-terms';

const HIGHEST = { 'revision.score.total': -1, 'revision.publishedAt': -1, _id: -1 } as const;
/** A missing date or score comes before every other, as it does in public-rows.ts. */
const SORTS: Record<ReturnType<typeof sortOf>, Record<string, 1 | -1>> = {
  relevance: { rank: 1, 'revision.publishedAt': -1, _id: -1 },
  newest: { 'revision.publishedAt': -1, _id: -1 },
  oldest: { 'revision.publishedAt': 1, _id: 1 },
  score_high: HIGHEST,
  score_low: { 'revision.score.total': 1, 'revision.publishedAt': -1, _id: -1 },
  score: HIGHEST,
  title: { titleKey: 1, _id: 1 },
};

/** Stored text with each value on a line of its own, as `strings` gives it in public-rows.ts. */
const lines = (paths: string[]): object => ({
  $reduce: {
    input: {
      $filter: {
        input: {
          $concatArrays: paths.map((path) => ({
            $cond: [{ $isArray: `$${path}` }, `$${path}`, [`$${path}`]],
          })),
        },
        cond: { $eq: [{ $type: '$$this' }, 'string'] },
      },
    },
    initialValue: null,
    in: { $cond: [{ $eq: ['$$value', null] }, '$$this', { $concat: ['$$value', '\n', '$$this'] }] },
  },
});
const textAt = (...paths: string[]): object => ({ $ifNull: [lines(paths), ''] });
const inPublication = (field: string): string => `revision.publication.${field}`;

const TEXT: Record<keyof SearchedText, object> = {
  title: textAt(inPublication('title')),
  authors: textAt(inPublication('authors')),
  publication: textAt('shortid', ...SEARCHED_PUBLICATION.map(inPublication)),
  answers: textAt(...DOME_FIELD_PATHS.map((p) => `revision.content.${p.replace('/', '.')}`)),
};
const IDENTIFIERS: Record<IdentifierSearch['field'], object> = {
  shortid: textAt('shortid'),
  doi: textAt(inPublication('doi')),
  pmid: textAt(inPublication('pmid')),
  pmcid: textAt(inPublication('pmcid')),
};

const matches = (input: unknown, { source, flags }: Pattern): object => ({
  $regexMatch: { input, regex: source, options: flags },
});

/** The same steps as `ranker` in public-rows.ts. */
function rankOf(search: WordSearch): object {
  const at =
    (field: keyof SearchedText) =>
    (p: Pattern): object =>
      matches(`$text.${field}`, p);
  const all = (has: (pattern: Pattern) => object): object => ({
    $and: search.terms.map((ways) => ({ $or: ways.map((way) => ({ $and: way.map(has) })) })),
  });
  const typed = (pattern: Pattern | undefined, field: keyof SearchedText): object[] =>
    pattern ? [at(field)(pattern)] : [];
  const branch = (when: object[], then: number): object => ({ case: { $or: when }, then });
  return {
    $switch: {
      branches: [
        branch(typed(search.whole, 'title'), RANK.same),
        branch(typed(search.phrase, 'title'), RANK.titlePhrase),
        branch([all(at('title'))], RANK.title),
        branch([...search.authors.map(at('authors')), all(at('publication'))], RANK.publication),
        branch(search.possibleAuthors.map(at('authors')), RANK.possibleAuthor),
        branch(typed(search.phrase, 'answers'), RANK.answerPhrase),
        branch([all((p) => ({ $or: [at('publication')(p), at('answers')(p)] }))], RANK.anywhere),
      ],
      default: 0,
    },
  };
}

/** Gives each entry its rank and leaves out those that do not match. */
const ranked = (text: object, rank: object): PipelineStage[] => [
  { $addFields: { text } },
  { $addFields: { rank } },
  { $match: { rank: { $gt: 0 } } },
];
/** The ways to read a search, in the order of `rankRows`. The first that finds an entry counts. */
const readings = (search: Search): PipelineStage[][] => [
  ...search.identifiers.map(({ field, pattern }) =>
    ranked(IDENTIFIERS[field], { $cond: [matches('$text', pattern), RANK.same, 0] }),
  ),
  ...[search.words, search.literal].flatMap((words) =>
    words ? [ranked(TEXT, rankOf(words))] : [],
  ),
];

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
  items: (PublicRow & { authorship: Authorship; rank?: number })[];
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
      items: found.items.map((item) => ({
        ...summaryView(item.source, people, ref(item.journalId)),
        ...((item.rank ?? 0) >= ANSWER_RANK ? { matchedIn: 'answers' as const } : {}),
      })),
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
      ...(found.also.length ? { search: { also: found.also } } : {}),
    };
  }

  /** Used until the index is loaded, and when there are too many entries to hold. */
  async fromDatabase(query: ListEntriesDto): Promise<Found> {
    const search = readSearch(query.q);
    const [result, yearRange] = await Promise.all([
      search ? this.reading(search).then((stages) => this.run(query, stages)) : this.run(query),
      this.yearRange(),
    ]);
    const scores = await this.store.scores(result.items.map((row) => row.revision));
    const kinds = new Map(result.authorship.map((a) => [a._id, a.count]));
    return {
      items: result.items.map((row) => ({
        journalId: row.journalId,
        ...(row.rank ? { rank: row.rank } : {}),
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
      also: search?.also ?? [],
    };
  }

  /** The words decide alone, before any filter. The last reading needs no check. */
  private async reading(search: Search): Promise<PipelineStage[]> {
    const all = readings(search);
    for (const stages of all.slice(0, -1)) {
      const found = await this.entries
        .aggregate([...publicEntries(), ...stages, { $limit: 1 }, { $project: { _id: 1 } }])
        .option({ maxTimeMS: this.config.mongo.maxTimeMs });
      if (found.length) return stages;
    }
    return all.at(-1)!;
  }

  private async run(query: ListEntriesDto, stages: PipelineStage[] = []): Promise<SearchResult> {
    const filters: PipelineStage.Match['$match'] = {};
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
        ...stages,
        { $addFields: { authorship: authorshipAt('revision') } },
        { $project: PROJECTION },
        {
          $facet: {
            items: [
              ...both,
              { $sort: SORTS[sortOf(query)] },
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
  rank: 1,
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
