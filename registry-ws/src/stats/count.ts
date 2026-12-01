import { DOME_FIELD_PATHS, DOME_FIELDS, DOME_SECTIONS } from '../scoring/fields';
import { SCORE_MAX } from '../scoring/score';
import type { StatsDto } from './stats.dto';

export interface StatsRow {
  journalId: string | null;
  year: string;
  /** One for each of the 21 fields, in the order of DOME_FIELD_PATHS. */
  reported: readonly boolean[];
}

const round = (value: number, places: number): number => Number(value.toFixed(places));

/** Counts every figure from what is reported, so they always agree with the score rule. */
export function countStats(rows: readonly StatsRow[], generated = new Date()): StatsDto {
  const years = new Map<string, number>();
  const scores = Array<number>(SCORE_MAX + 1).fill(0);
  const reported = new Map<string, number>();
  for (const row of rows) {
    const year = row.year.trim();
    if (year) years.set(year, (years.get(year) ?? 0) + 1);
    let total = 0;
    DOME_FIELD_PATHS.forEach((path, i) => {
      if (!row.reported[i]) return;
      total++;
      reported.set(path, (reported.get(path) ?? 0) + 1);
    });
    scores[total] = (scores[total] ?? 0) + 1;
  }
  const share = (n: number): number => (rows.length ? n / rows.length : 0);
  return {
    entries: rows.length,
    journals: new Set(rows.flatMap((r) => r.journalId ?? [])).size,
    byYear: [...years].sort().map(([year, count]) => ({ year, count })),
    byScore: scores.map((count, score) => ({ score, count })),
    bySection: DOME_SECTIONS.map((section) => {
      const counts = DOME_FIELDS[section].map((field) => ({
        field,
        n: reported.get(`${section}/${field}`) ?? 0,
      }));
      return {
        section,
        meanDone: round(share(counts.reduce((sum, c) => sum + c.n, 0)), 2),
        fields: counts.map(({ field, n }) => ({ field, reportedShare: round(share(n), 4) })),
      };
    }),
    generated,
  };
}
