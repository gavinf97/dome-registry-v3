import { DOME_FIELDS, DOME_SECTIONS } from '../../registry-ws/src/scoring/fields';
import { isObject } from './names';
import type { ArchiveRecord } from './records';

const PUBLICATION = ['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'pmcid'] as const;
const FIELDS = DOME_SECTIONS.flatMap((s) => DOME_FIELDS[s].map((f) => [s, f] as const));

export const CSV_COLUMNS: readonly string[] = [
  'id',
  'uri',
  'version',
  'published_at',
  ...PUBLICATION,
  'tags',
  'score',
  'authorship',
  'flag',
  'flag_reason',
  ...FIELDS.map(([s, f]) => `${s}_${f}`),
];

/** A spreadsheet runs a cell that starts with one of these, also after spaces or in full width. */
const FORMULA = /^[\s\p{Cf}]*[=+\-@\t\r\n＝＋－＠]/u;

export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA.test(text) ? `'${text}` : text;
  return /[",\r\n']/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const row = (cells: readonly unknown[]): string => `${cells.map(csvCell).join(',')}\r\n`;

export function toCsv(records: readonly ArchiveRecord[]): string {
  const lines = records.map(({ entry, flag, ...r }) => {
    const tags = entry.publication.tags;
    return row([
      r.id,
      r.uri,
      r.version,
      r.publishedAt,
      ...PUBLICATION.map((key) => entry.publication[key]),
      Array.isArray(tags) ? tags.join('; ') : '',
      entry.score,
      r.authorship,
      flag?.kind,
      flag?.reason,
      ...FIELDS.map(([section, field]) => {
        const answers = entry[section];
        return isObject(answers) ? answers[field] : '';
      }),
    ]);
  });
  return row(CSV_COLUMNS) + lines.join('');
}
