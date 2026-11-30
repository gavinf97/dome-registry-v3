import type { DomeContent } from '../scoring/fields';
import { DOME_FIELDS, DOME_SECTIONS } from '../scoring/fields';
import { computeScore, isReported, SCORE_MAX } from '../scoring/score';
import type { StatsDto } from './stats.dto';

export interface StatsRow {
  journalId: string | null;
  year: string;
  content: Partial<DomeContent>;
}

const round = (value: number, places: number): number => Number(value.toFixed(places));

/** Counts every figure from the published content, so they always agree with the score rule. */
export function countStats(rows: readonly StatsRow[], generated = new Date()): StatsDto {
  const years = new Map<string, number>();
  const scores = Array<number>(SCORE_MAX + 1).fill(0);
  const reported = new Map<string, number>();
  for (const row of rows) {
    const year = row.year.trim();
    if (year) years.set(year, (years.get(year) ?? 0) + 1);
    const { total } = computeScore(row.content);
    scores[total] = (scores[total] ?? 0) + 1;
    for (const section of DOME_SECTIONS)
      for (const field of DOME_FIELDS[section])
        if (isReported(row.content?.[section]?.[field])) {
          const key = `${section}/${field}`;
          reported.set(key, (reported.get(key) ?? 0) + 1);
        }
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
