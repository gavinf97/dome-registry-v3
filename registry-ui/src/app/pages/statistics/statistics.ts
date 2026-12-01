import { DatePipe, DecimalPipe, PercentPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { DOME_SECTIONS, fieldByPath } from '../../core/dome/fields';
import { plural } from '../../core/dome/labels';
import { InfoTip } from '../../shared/info-tip';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Column, ColumnChart } from './column-chart';
import { ShareChart } from './share-chart';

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

@Component({
  selector: 'app-statistics',
  imports: [InfoTip, ColumnChart, DatePipe, DecimalPipe, LoadError, Loading, PercentPipe, RouterLink, ShareChart],
  templateUrl: './statistics.html',
  styleUrl: './statistics.scss',
})
export class Statistics {
  private readonly api = inject(EntriesApi);
  protected readonly stats = rxResource({ stream: () => this.api.stats() });

  protected readonly years = computed(() =>
    this.stats.hasValue() ? everyYear(this.stats.value().byYear) : [],
  );
  protected readonly scores = computed(() =>
    this.stats.hasValue()
      ? this.stats.value().byScore.map((s) => ({ label: String(s.score), value: s.count }))
      : [],
  );
  protected readonly yearSummary = computed(() => {
    const top = [...this.years()].sort((a, b) => b.value - a.value)[0];
    return top
      ? `Entries by year of the paper. The most are from ${top.label}, with ${plural(top.value, 'entry', 'entries')}. The table below has every value.`
      : '';
  });
  protected readonly scoreSummary = computed(() => {
    const top = [...this.scores()].sort((a, b) => b.value - a.value)[0];
    return top
      ? `Entries by number of fields reported, from 0 to 21. The most common number is ${top.label}. The table below has every value.`
      : '';
  });

  protected readonly sections = computed(() =>
    this.stats.hasValue()
      ? this.stats.value().bySection.map((s) => {
          const section = DOME_SECTIONS.find((d) => d.key === s.section);
          const label = section?.label ?? s.section;
          const fields = s.fields.map((f) => ({
            label: fieldByPath(`${s.section}/${f.field}`)?.label ?? f.field,
            share: f.reportedShare,
          }));
          return {
            key: s.section,
            label,
            meanDone: s.meanDone,
            max: section?.fields.length ?? s.fields.length,
            fields,
            summary: `${label}. Share of entries that report each field. The table below has every value.`,
          };
        })
      : [],
  );
}
