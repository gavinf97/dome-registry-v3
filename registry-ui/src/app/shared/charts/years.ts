import { Column } from './column-chart';

/** The API leaves out years with no entries. A gap in time should look like one. */
export function everyYear(rows: { year: string; count: number }[]): Column[] {
  const years = rows.map((r) => Number(r.year)).filter((y) => Number.isInteger(y) && y > 1900);
  if (!years.length) return rows.map((r) => ({ label: r.year, value: r.count }));
  const first = Math.min(...years);
  const span = Math.min(Math.max(...years) - first, 100);
  const counts = new Map(rows.map((r) => [r.year, r.count]));
  return Array.from({ length: span + 1 }, (_, i) => {
    const label = String(first + i);
    return { label, value: counts.get(label) ?? 0 };
  });
}

export interface Split {
  label: string;
  ai: number;
  human: number;
}

/** The same for the two ways an entry can be created. */
export function everySplitYear(rows: { year: string; ai: number; human: number }[]): Split[] {
  const by = new Map(rows.map((r) => [r.year, r]));
  return everyYear(rows.map((r) => ({ year: r.year, count: r.ai + r.human }))).map(({ label }) => ({
    label,
    ai: by.get(label)?.ai ?? 0,
    human: by.get(label)?.human ?? 0,
  }));
}
