import { Stats } from '../../core/api/types';
import { DOME_SECTIONS, DomeSection, fieldByPath } from '../../core/dome/fields';

export interface FieldShare {
  path: string;
  code: string;
  label: string;
  /** Share of entries that report the field, 0 to 1. */
  reported: number;
  /** Share of entries that leave it out. */
  left: number;
}

export interface SectionShare {
  section: DomeSection;
  meanDone: number;
  fields: FieldShare[];
}

export function sectionShares(rows: Stats['bySection']): SectionShare[] {
  return DOME_SECTIONS.flatMap((section) => {
    const row = rows.find((r) => r.section === section.key);
    if (!row) return [];
    const fields = row.fields.flatMap(({ field, reportedShare }) => {
      const known = fieldByPath(`${section.key}/${field}`);
      const reported = Math.min(1, Math.max(0, reportedShare));
      return known ? [{ path: known.path, code: known.code, label: known.label, reported, left: 1 - reported }] : [];
    });
    return [{ section, meanDone: row.meanDone, fields }];
  });
}

/** A share in words. A share close to none or all keeps a decimal, so it is never rounded to either. */
export function percent(share: number): string {
  const value = Math.round(share * 1e6) / 1e4;
  if (value === 0 || value === 100) return `${value}%`;
  if (value < 0.1) return 'under 0.1%';
  if (value > 99.9) return 'over 99.9%';
  return `${value < 10 || value > 90 ? value.toFixed(1).replace(/\.0$/, '') : Math.round(value)}%`;
}

/** The round number that ends an axis which starts at nothing. */
export function axisEnd(largest: number): number {
  return [0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.6, 0.8].find((end) => largest <= end) ?? 1;
}
