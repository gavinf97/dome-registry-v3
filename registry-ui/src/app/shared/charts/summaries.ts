import { plural } from '../../core/dome/labels';
import { Column } from './column-chart';
import { Split } from './years';

const n = (value: number) => value.toLocaleString('en-GB');
const entries = (n: number) => plural(n, 'entry', 'entries');

/** What a screen reader says for a chart of entries by year. */
export function yearsSummary(years: readonly Split[]): string {
  if (!years.length) return 'No entry has a year.';
  const total = (y: Split) => y.ai + y.human;
  const top = years.reduce((best, y) => (total(y) > total(best) ? y : best));
  const span = years.length > 1 ? `${years[0].label} to ${years[years.length - 1].label}` : years[0].label;
  return `Entries by year of the paper, ${span}. Most are from ${top.label} with ${entries(total(top))}, ${n(top.ai)} of them AI assisted and ${n(top.human)} by people.`;
}

/** The same for the number of fields that entries report. */
export function scoresSummary(scores: readonly Column[]): string {
  const held = scores.filter((s) => s.value);
  if (!held.length) return 'No entry has a score.';
  const top = held.reduce((best, s) => (s.value > best.value ? s : best));
  return `Entries by number of fields reported, from ${held[0].label} to ${held[held.length - 1].label} of 21. The most common number is ${top.label}, with ${entries(top.value)}.`;
}
