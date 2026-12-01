import type { Types } from 'mongoose';
import type { Entry, Publication, Revision } from '../models';
import { DOME_FIELD_PATHS, DomeContent } from '../scoring/fields';
import { computeScore, isCurrent, isReported } from '../scoring/score';
import { AUTHORSHIPS } from './authorship';
import type { Authorship } from './authorship';
import type { ListEntriesDto } from './dto/inputs';
import type { ScoreDto, YearRangeDto } from './dto/views';
import type { SummarySource } from './entry-views';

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
export const MAX_TERMS = 8;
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
  /** Every searched field in lower case, one to a line. */
  text: string;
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
    text: [
      row.shortid,
      ...SEARCHED_PUBLICATION.flatMap((f) => strings(publication[f])),
      ...answers.flatMap(strings),
    ]
      .join('\n')
      .toLowerCase(),
    reported: answers.map((value, i) => isReported(value, DOME_FIELD_PATHS[i])),
  };
}

export interface Found {
  items: PublicEntryRowView[];
  total: number;
  journals: { id: string; count: number }[];
  years: { year: string; count: number }[];
  authorship: Record<Authorship, number>;
  yearRange: YearRangeDto | null;
}
export type PublicEntryRowView = Pick<PublicEntryRow, 'source' | 'journalId'>;

export const termsOf = (q: string | undefined): string[] =>
  (q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, MAX_TERMS);

const before = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);
const newestFirst = (a: PublicEntryRow, b: PublicEntryRow): number =>
  before(b.publishedAt, a.publishedAt) || before(b.id, a.id);

const highestFirst = (a: PublicEntryRow, b: PublicEntryRow): number =>
  before(b.scoreTotal, a.scoreTotal) || newestFirst(a, b);

const SORTS: Record<ListEntriesDto['sort'], (a: PublicEntryRow, b: PublicEntryRow) => number> = {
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
  const terms = termsOf(query.q).map((t) => t.toLowerCase());
  const matching = rows.filter(
    (row) =>
      (!query.journal || row.journalId === query.journal) &&
      (!query.minScore || row.scoreTotal >= query.minScore) &&
      terms.every((term) => row.text.includes(term)),
  );
  const isInYears = inYears(query);
  const byYear = matching.filter(isInYears);
  const byAuthorship = query.authorship
    ? matching.filter((row) => row.authorship === query.authorship)
    : matching;
  const both = query.authorship ? byAuthorship.filter(isInYears) : byYear;
  const kinds = new Map(tally(byYear, (row) => row.authorship));
  return {
    items: both.toSorted(SORTS[query.sort]).slice(query.skip, query.skip + query.limit),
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
  };
}
