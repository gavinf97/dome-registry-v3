import type { Authorship } from '../entries/authorship';
import { usesRegistry } from '../journals/registry-journals';
import { DOME_FIELD_PATHS, DOME_FIELDS, DOME_SECTIONS } from '../scoring/fields';
import { SCORE_MAX } from '../scoring/score';
import type { JournalStatsDto, SectionStatsDto, StatsDto } from './stats.dto';

export interface StatsRow {
  journalId: string | null;
  year: string;
  authorship: Authorship;
  /** One for each of the 21 fields, in the order of DOME_FIELD_PATHS. */
  reported: readonly boolean[];
}

const TOP_JOURNALS = 20;
const round = (value: number, places: number): number => Number(value.toFixed(places));
const totalOf = (row: StatsRow): number =>
  DOME_FIELD_PATHS.reduce((n, _, i) => n + (row.reported[i] ? 1 : 0), 0);
const meanOf = (rows: readonly StatsRow[]): number =>
  rows.length ? round(rows.reduce((n, row) => n + totalOf(row), 0) / rows.length, 2) : 0;

function authorshipCounts(rows: readonly StatsRow[]): { ai: number; human: number } {
  const ai = rows.filter((row) => row.authorship === 'ai').length;
  return { ai, human: rows.length - ai };
}

function groups(
  rows: readonly StatsRow[],
  value: (row: StatsRow) => string | null,
): [string, StatsRow[]][] {
  const found = new Map<string, StatsRow[]>();
  for (const row of rows) {
    const key = value(row);
    if (!key) continue;
    const group = found.get(key);
    if (group) group.push(row);
    else found.set(key, [row]);
  }
  return [...found];
}

const years = (rows: readonly StatsRow[]): [string, StatsRow[]][] =>
  groups(rows, (row) => row.year.trim()).sort((a, b) => (a[0] < b[0] ? -1 : 1));

const authorshipByYear = (rows: readonly StatsRow[]) =>
  years(rows).map(([year, of]) => ({ year, ...authorshipCounts(of) }));

function sections(rows: readonly StatsRow[]): SectionStatsDto[] {
  const share = (n: number): number => (rows.length ? n / rows.length : 0);
  return DOME_SECTIONS.map((section) => {
    const counts = DOME_FIELDS[section].map((field) => {
      const i = DOME_FIELD_PATHS.indexOf(`${section}/${field}`);
      return { field, n: rows.filter((row) => row.reported[i]).length };
    });
    return {
      section,
      meanDone: round(share(counts.reduce((sum, c) => sum + c.n, 0)), 2),
      fields: counts.map(({ field, n }) => ({ field, reportedShare: round(share(n), 4) })),
    };
  });
}

/** Counts every figure from what is reported, so they always agree with the score rule. */
export function countStats(
  rows: readonly StatsRow[],
  names: ReadonlyMap<string, string> = new Map(),
  generated = new Date(),
): StatsDto {
  const scores = Array<number>(SCORE_MAX + 1).fill(0);
  for (const row of rows) scores[totalOf(row)]! += 1;
  const journals = groups(rows, (row) => row.journalId);
  return {
    entries: rows.length,
    journals: journals.length,
    byYear: years(rows).map(([year, of]) => ({ year, count: of.length })),
    byScore: scores.map((count, score) => ({ score, count })),
    bySection: sections(rows),
    meanScore: meanOf(rows),
    authorship: authorshipCounts(rows),
    authorshipByYear: authorshipByYear(rows),
    meanByYear: years(rows).map(([year, of]) => ({
      year,
      mean: meanOf(of),
      entries: of.length,
    })),
    topJournals: journals
      .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
      .slice(0, TOP_JOURNALS)
      .map(([id, of]) => ({
        id,
        name: names.get(id) ?? id,
        entries: of.length,
        meanScore: meanOf(of),
        usesRegistry: usesRegistry(id),
      })),
    generated,
  };
}

/** The same figures for the entries of one journal. */
export const countJournal = (
  rows: readonly StatsRow[],
  generated = new Date(),
): JournalStatsDto => ({
  entries: rows.length,
  meanScore: meanOf(rows),
  authorship: authorshipCounts(rows),
  byYear: authorshipByYear(rows),
  bySection: sections(rows),
  generated,
});
