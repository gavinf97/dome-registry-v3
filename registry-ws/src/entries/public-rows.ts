import type { Types } from 'mongoose';
import type { Entry, Publication, Revision } from '../models';
import { DOME_FIELD_PATHS, DomeContent } from '../scoring/fields';
import { computeScore, isCurrent, isReported } from '../scoring/score';
import { AUTHORSHIPS } from './authorship';
import type { Authorship } from './authorship';
import type { ListEntriesDto } from './dto/inputs';
import type { ScoreDto, YearRangeDto } from './dto/views';
import type { SummarySource } from './entry-views';
import { RANK, readSearch } from './search-terms';
import type { IdentifierSearch, Pattern, Search, WordSearch } from './search-terms';

/** The parts of a publication that a search reads. */
export const SEARCHED_PUBLICATION = [
  'title',
  'authors',
  'journal',
  'year',
  'doi',
  'pmid',
  'pmcid',
  'tags',
] as const;
const MAX_FACETS = 200;
/** The oldest year the submission rules accept. */
export const OLDEST_YEAR = '1950';
export const FOUR_DIGITS = /^\d{4}$/;
export const newestYear = (): string => String(new Date().getUTCFullYear() + 1);

/** One public entry as it comes from the database, with its published revision. */
export interface LoadedRow {
  _id: Types.ObjectId;
  shortid: string;
  journalId?: string | null;
  isAiGenerated?: boolean | null;
  publishedVersions: number;
  publishedRevisionId: Types.ObjectId;
  flag?: Entry['flag'];
  rev: number;
  updatedAt: Date;
  authorship: Authorship;
  revision: Pick<Revision, '_id' | 'updatedAt' | 'publishedAt' | 'versionNumber' | 'score'> & {
    publication?: Partial<Publication>;
    content?: Partial<DomeContent>;
  };
}

/** What a search reads. Each field starts on a new line. */
export interface SearchedText {
  title: string;
  authors: string;
  /** The short id and SEARCHED_PUBLICATION, so the title and authors as well. */
  publication: string;
  answers: string;
}

/** One public entry as it is kept in memory. */
export interface PublicEntryRow {
  id: string;
  /** Changes whenever the entry or its published revision changes. */
  stamp: string;
  journalId: string | null;
  year: unknown;
  authorship: Authorship;
  source: SummarySource;
  scoreTotal: number;
  publishedAt: number;
  titleKey: string;
  text: SearchedText;
  identifiers: Record<IdentifierSearch['field'], string>;
  /** One for each of the 21 fields, in the order of DOME_FIELD_PATHS. */
  reported: boolean[];
}

const time = (value: unknown): string => (value instanceof Date ? String(value.getTime()) : '');

export type Stamped = Pick<
  LoadedRow,
  'rev' | 'updatedAt' | 'publishedRevisionId' | 'journalId' | 'isAiGenerated' | 'flag'
> & { revision?: { updatedAt?: Date } };

export const stampOf = (row: Stamped): string =>
  [
    row.rev,
    time(row.updatedAt),
    String(row.publishedRevisionId),
    row.journalId ?? '',
    String(row.isAiGenerated ?? null),
    row.flag ? `${row.flag.kind} ${time(row.flag.at)} ${row.flag.reason}` : '',
    time(row.revision?.updatedAt),
  ].join('|');

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : typeof value === 'string'
      ? [value]
      : [];

const answer = (content: LoadedRow['revision']['content'], path: string): unknown => {
  const [section, field] = path.split('/') as [keyof DomeContent, string];
  return content?.[section]?.[field];
};

/** MongoDB lowers only A to Z in a sort key, so the order here is the same. */
const asciiLower = (text: string): string => text.replace(/[A-Z]+/g, (s) => s.toLowerCase());

export function toPublicRow(row: LoadedRow): PublicEntryRow {
  const { revision } = row;
  const { publication = {}, content } = revision;
  const stored = revision.score as Partial<ScoreDto> | undefined;
  const score = isCurrent(revision.score) ? revision.score : computeScore(content);
  const answers = DOME_FIELD_PATHS.map((path) => answer(content, path));
  const { title, authors, journal, year, doi } = publication;
  return {
    id: String(row._id),
    stamp: stampOf(row),
    journalId: row.journalId ?? null,
    year,
    authorship: row.authorship,
    source: {
      entry: {
        shortid: row.shortid,
        isAiGenerated: row.isAiGenerated ?? null,
        publishedVersions: row.publishedVersions,
        ...(row.flag ? { flag: row.flag } : {}),
      },
      revision: {
        publication: { title, authors, journal, year, doi } as Publication,
        publishedAt: revision.publishedAt,
        versionNumber: revision.versionNumber,
        updatedAt: revision.updatedAt,
      },
      score,
      authorship: row.authorship,
    },
    // A row without a score sorts last, as it does in the database.
    scoreTotal: stored?.total === undefined ? -1 : score.total,
    publishedAt: revision.publishedAt?.getTime() ?? -Infinity,
    titleKey: asciiLower(typeof title === 'string' ? title : ''),
    text: {
      title: strings(title).join('\n'),
      authors: strings(authors).join('\n'),
      publication: [
        row.shortid,
        ...SEARCHED_PUBLICATION.flatMap((f) => strings(publication[f])),
      ].join('\n'),
      answers: answers.flatMap(strings).join('\n'),
    },
    identifiers: {
      shortid: row.shortid,
      doi: strings(doi).join('\n'),
      pmid: strings(publication.pmid).join('\n'),
      pmcid: strings(publication.pmcid).join('\n'),
    },
    reported: answers.map((value, i) => isReported(value, DOME_FIELD_PATHS[i])),
  };
}

export interface Found {
  items: FoundItem[];
  total: number;
  journals: { id: string; count: number }[];
  years: { year: string; count: number }[];
  authorship: Record<Authorship, number>;
  yearRange: YearRangeDto | null;
  /** Spellings that were added to the search. */
  also: string[];
}
export type FoundItem = Pick<PublicEntryRow, 'source' | 'journalId'> & {
  /** From RANK. Undefined when nothing was typed. */
  rank?: number;
};

type Sort = NonNullable<ListEntriesDto['sort']>;
/** The best match first when there are words, and the newest entry first when there are none. */
export const sortOf = ({ sort, q }: ListEntriesDto): Sort =>
  sort ?? (q?.trim() ? 'relevance' : 'newest');

type Test = (text: string) => boolean;
const tester = ({ source, flags }: Pattern): Test => {
  const pattern = new RegExp(source, `${flags}u`);
  return (text) => pattern.test(text);
};

/** The rank of an entry in a search for words, or 0 when it does not match. */
function ranker(search: WordSearch): (text: SearchedText) => number {
  const terms = search.terms.map((ways) => ways.map((way) => way.map(tester)));
  const whole = search.whole && tester(search.whole);
  const phrase = search.phrase && tester(search.phrase);
  const authors = search.authors.map(tester);
  const possibleAuthors = search.possibleAuthors.map(tester);
  const all = (has: (test: Test) => boolean): boolean =>
    terms.every((ways) => ways.some((way) => way.every(has)));
  return ({ title, authors: names, publication, answers }) => {
    if (whole?.(title)) return RANK.same;
    if (phrase?.(title)) return RANK.titlePhrase;
    if (all((t) => t(title))) return RANK.title;
    if (authors.some((t) => t(names)) || all((t) => t(publication))) return RANK.publication;
    if (possibleAuthors.some((t) => t(names))) return RANK.possibleAuthor;
    if (phrase?.(answers)) return RANK.answerPhrase;
    return all((t) => t(publication) || t(answers)) ? RANK.anywhere : 0;
  };
}

/** The entries that match, with their rank. The words decide alone, before any filter. */
export function rankRows(
  rows: readonly PublicEntryRow[],
  search: Search,
): Map<PublicEntryRow, number> {
  const ranked = (rank: (row: PublicEntryRow) => number): Map<PublicEntryRow, number> =>
    new Map(rows.map((row) => [row, rank(row)] as const).filter(([, n]) => n > 0));
  for (const { field, pattern } of search.identifiers) {
    const test = tester(pattern);
    const found = ranked((row) => (test(row.identifiers[field]) ? RANK.same : 0));
    if (found.size) return found;
  }
  for (const words of [search.words, search.literal]) {
    if (!words) continue;
    const rank = ranker(words);
    const found = ranked((row) => rank(row.text));
    if (found.size) return found;
  }
  return new Map();
}

const before = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);
const newestFirst = (a: PublicEntryRow, b: PublicEntryRow): number =>
  before(b.publishedAt, a.publishedAt) || before(b.id, a.id);

const highestFirst = (a: PublicEntryRow, b: PublicEntryRow): number =>
  before(b.scoreTotal, a.scoreTotal) || newestFirst(a, b);

const SORTS: Record<
  Exclude<Sort, 'relevance'>,
  (a: PublicEntryRow, b: PublicEntryRow) => number
> = {
  newest: newestFirst,
  oldest: (a, b) => newestFirst(b, a),
  score_high: highestFirst,
  score_low: (a, b) => before(a.scoreTotal, b.scoreTotal) || newestFirst(a, b),
  score: highestFirst,
  title: (a, b) => before(a.titleKey, b.titleKey) || before(a.id, b.id),
};

function inYears(query: ListEntriesDto): (row: PublicEntryRow) => boolean {
  const { year: only, yearFrom: from, yearTo: to } = query;
  if (!only && !from && !to) return () => true;
  return ({ year }) =>
    typeof year === 'string' &&
    FOUR_DIGITS.test(year) &&
    (!only || year === only) &&
    (!from || year >= from) &&
    (!to || year <= to);
}

/** Counts of each value, left out when empty. */
function tally(
  rows: PublicEntryRow[],
  value: (row: PublicEntryRow) => unknown,
): [string, number][] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const v = value(row);
    if (typeof v === 'string' && v !== '') counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts];
}

export function yearRangeOf(rows: readonly PublicEntryRow[]): YearRangeDto | null {
  const newest = newestYear();
  let range: YearRangeDto | null = null;
  for (const { year } of rows) {
    if (typeof year !== 'string' || !FOUR_DIGITS.test(year)) continue;
    if (year < OLDEST_YEAR || year > newest) continue;
    range ??= { from: year, to: year };
    if (year < range.from) range.from = year;
    if (year > range.to) range.to = year;
  }
  return range;
}

/** The same answer as the query in EntrySearch, from rows in memory. A test compares the two. */
export function searchRows(rows: readonly PublicEntryRow[], query: ListEntriesDto): Found {
  const search = readSearch(query.q);
  const ranks = search && rankRows(rows, search);
  const matching = (ranks ? [...ranks.keys()] : rows).filter(
    (row) =>
      (!query.journal || row.journalId === query.journal) &&
      (!query.minScore || row.scoreTotal >= query.minScore),
  );
  const rankOf = (row: PublicEntryRow): number => ranks?.get(row) ?? 0;
  const sort = sortOf(query);
  const order =
    sort === 'relevance'
      ? (a: PublicEntryRow, b: PublicEntryRow): number =>
          before(rankOf(a), rankOf(b)) || newestFirst(a, b)
      : SORTS[sort];
  const isInYears = inYears(query);
  const byYear = matching.filter(isInYears);
  const byAuthorship = query.authorship
    ? matching.filter((row) => row.authorship === query.authorship)
    : matching;
  const both = query.authorship ? byAuthorship.filter(isInYears) : byYear;
  const kinds = new Map(tally(byYear, (row) => row.authorship));
  return {
    items: both
      .toSorted(order)
      .slice(query.skip, query.skip + query.limit)
      .map((row) => ({
        source: row.source,
        journalId: row.journalId,
        ...(ranks ? { rank: rankOf(row) } : {}),
      })),
    total: both.length,
    journals: tally(both, (row) => row.journalId)
      .sort((a, b) => b[1] - a[1] || before(a[0], b[0]))
      .slice(0, MAX_FACETS)
      .map(([id, count]) => ({ id, count })),
    // Each filter is left out of its own counts, so that the other choices still show a number.
    years: tally(byAuthorship, (row) => row.year)
      .sort((a, b) => before(b[0], a[0]))
      .slice(0, MAX_FACETS)
      .map(([year, count]) => ({ year, count })),
    authorship: Object.fromEntries(
      AUTHORSHIPS.map((a) => [a, kinds.get(a) ?? 0]),
    ) as Found['authorship'],
    yearRange: yearRangeOf(rows),
    also: search?.also ?? [],
  };
}
