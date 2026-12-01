import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { ColumnChart } from '../../shared/charts/column-chart';
import { MeanYears } from '../../shared/charts/mean-years';
import { RankedBars } from '../../shared/charts/ranked-bars';
import { SectionCards } from '../../shared/charts/section-cards';
import { axisEnd, percent, sectionShares } from '../../shared/charts/shares';
import { SplitBar } from '../../shared/charts/split-bar';
import { StackedYears } from '../../shared/charts/stacked-years';
import { scoresSummary, yearsSummary } from '../../shared/charts/summaries';
import { everySplitYear } from '../../shared/charts/years';
import { InfoTip } from '../../shared/info-tip';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { StatTile } from '../../shared/stat-tile';

const FIELDS = 6;
const JOURNALS = 8;
const n = (value: number) => value.toLocaleString('en-GB');

@Component({
  selector: 'app-trends',
  imports: [ColumnChart, DatePipe, InfoTip, LoadError, Loading, MeanYears, RankedBars, RouterLink, SectionCards, SplitBar, StackedYears, StatTile],
  templateUrl: './trends.html',
  styleUrl: './trends.scss',
})
export class Trends {
  private readonly api = inject(EntriesApi);
  protected readonly stats = rxResource({ stream: () => this.api.stats() });
  private readonly figures = computed(() => (this.stats.hasValue() ? this.stats.value() : null));
  protected readonly percent = percent;

  protected readonly tiles = computed(() => {
    const s = this.figures();
    return [
      { icon: 'documentation', value: s && n(s.entries), label: 'published entries', link: '/browse' },
      { icon: 'book', value: s && n(s.journals), label: 'journals', link: '/journals' },
      { icon: 'chart-bar', value: s && s.meanScore.toFixed(1), label: 'of 21 fields reported on average' },
      {
        icon: 'chart-pie',
        value: s && percent(s.authorship.ai / Math.max(1, s.authorship.ai + s.authorship.human)),
        label: 'of entries are AI assisted',
        link: '/browse',
        query: { authorship: 'ai' },
      },
    ];
  });

  private readonly fields = computed(() => sectionShares(this.figures()?.bySection ?? []).flatMap((s) => s.fields));
  protected readonly reported = computed(() =>
    [...this.fields()]
      .sort((a, b) => b.reported - a.reported)
      .slice(0, FIELDS)
      .map((f) => ({ code: f.code, label: f.label, value: f.reported, text: percent(f.reported) })),
  );
  protected readonly left = computed(() =>
    [...this.fields()]
      .filter((f) => f.left > 0)
      .sort((a, b) => b.left - a.left)
      .slice(0, FIELDS)
      .map((f) => ({ code: f.code, label: f.label, value: f.left, text: percent(f.left) })),
  );
  /** The parts left out are small, so a full bar stands for less than all. The card says how much. */
  protected readonly leftEnd = computed(() => axisEnd(this.left()[0]?.value ?? 0));

  /** Numbers of fields below the lowest are empty. The card says where the columns begin. */
  protected readonly scores = computed(() => {
    const rows = this.figures()?.byScore ?? [];
    const first = rows.findIndex((s) => s.count > 0);
    return rows.slice(Math.max(0, first)).map((s) => ({ label: String(s.score), value: s.count }));
  });
  protected readonly scoreWords = computed(() => scoresSummary(this.scores()));
  protected readonly lowest = computed(() => Number(this.scores()[0]?.label ?? 0));

  protected readonly means = computed(() => [...(this.figures()?.meanByYear ?? [])].sort((a, b) => (a.year < b.year ? -1 : 1)));
  protected readonly meanWords = computed(() => {
    const years = this.means().filter((y) => /^\d{4}$/.test(y.year) && y.entries > 0);
    if (!years.length) return 'No entry has a year.';
    const [first, last] = [years[0], years[years.length - 1]];
    return `Mean number of fields reported by year of the paper, ${first.mean.toFixed(1)} of 21 in ${first.year} and ${last.mean.toFixed(1)} in ${last.year}.`;
  });

  protected readonly years = computed(() => everySplitYear(this.figures()?.authorshipByYear ?? []));
  protected readonly yearWords = computed(() => yearsSummary(this.years()));

  protected readonly journals = computed(() =>
    [...(this.figures()?.topJournals ?? [])]
      .sort((a, b) => b.entries - a.entries)
      .slice(0, JOURNALS)
      .map((j) => ({
        label: j.name,
        value: j.entries,
        text: n(j.entries),
        link: `/journals/${j.id}`,
        marked: j.usesRegistry,
        note: j.usesRegistry ? 'Uses DOME Registry' : undefined,
      })),
  );
}
