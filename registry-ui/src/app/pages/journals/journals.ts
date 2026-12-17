import { Component, computed, inject, input, linkedSignal, numberAttribute } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { Journal } from '../../core/api/types';
import { plural } from '../../core/dome/labels';
import { RankedBars } from '../../shared/charts/ranked-bars';
import { percent } from '../../shared/charts/shares';
import { StackedYears } from '../../shared/charts/stacked-years';
import { yearsSummary } from '../../shared/charts/summaries';
import { everySplitYear } from '../../shared/charts/years';
import { CardRow } from '../../shared/card-row';
import { JournalSearch } from '../../shared/journal-search';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Pager } from '../../shared/pager';
import { StatTile } from '../../shared/stat-tile';
import { journalLogo } from './logos';
import { observatoryLink } from './observatory';

const LIMIT = 25;
/** One more than a page holds, which shows whether there is a next page. */
const ASKED = LIMIT + 1;
const RANKED = 10;

const n = (value: number) => value.toLocaleString('en-GB');

@Component({
  selector: 'app-journals',
  imports: [CardRow, JournalSearch, LoadError, Loading, Pager, RankedBars, RouterLink, StackedYears, StatTile],
  templateUrl: './journals.html',
  styleUrl: './journals.scss',
})
export class Journals {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);
  readonly q = input('');
  readonly skip = input(0, { transform: (v: unknown) => Math.max(0, numberAttribute(v, 0)) });

  protected readonly limit = LIMIT;
  protected readonly plural = plural;
  protected readonly observatoryLink = observatoryLink;
  protected readonly words = computed(() => (this.q() ?? '').trim());

  protected readonly stats = rxResource({ stream: () => this.api.stats() });
  /** Journals that use the Registry come first in the list without words. */
  private readonly first = rxResource({ stream: () => this.api.journals('', ASKED) });
  protected readonly found = rxResource({
    params: () => ({ q: this.words(), skip: this.skip() }),
    stream: ({ params }) => this.api.journals(params.q, ASKED, params.skip),
  });

  private readonly page = linkedSignal<Journal[] | undefined, Journal[] | undefined>({
    source: () => (this.found.hasValue() ? this.found.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly journals = computed(() => this.page()?.slice(0, LIMIT));
  protected readonly more = computed(() => (this.page()?.length ?? 0) > LIMIT);
  protected readonly range = computed(() => {
    const shown = this.journals()?.length ?? 0;
    return shown ? `Showing ${n(this.skip() + 1)} to ${n(this.skip() + shown)}` : '';
  });

  private readonly figures = computed(() => (this.stats.hasValue() ? this.stats.value() : null));

  protected readonly users = computed(() =>
    this.first.hasValue()
      ? this.first
          .value()
          .filter((j) => j.usesRegistry)
          .slice(0, LIMIT)
          .map((j) => ({ ...j, logo: journalLogo(j.id), meanScore: this.figures()?.topJournals.find((t) => t.id === j.id)?.meanScore }))
      : null,
  );

  /** More journals use the Registry than the row shows. The full list has them first. */
  protected readonly manyUsers = computed(() => this.first.hasValue() && this.first.value().filter((j) => j.usesRegistry).length > LIMIT);

  protected readonly tiles = computed(() => {
    const s = this.figures();
    const users = this.users();
    return [
      { icon: 'documentation', value: s && n(s.entries), label: 'published entries', link: '/browse' },
      { icon: 'book', value: s && n(s.journals), label: 'journals with entries' },
      { icon: 'check-circle', value: users && n(users.length) + (this.manyUsers() ? '+' : ''), label: users?.length === 1 ? 'journal uses DOME Registry' : 'journals use DOME Registry' },
      {
        icon: 'chart-pie',
        value: s && percent(s.authorship.ai / Math.max(1, s.authorship.ai + s.authorship.human)),
        label: 'of entries are AI assisted',
        link: '/browse',
        query: { authorship: 'ai' },
      },
    ];
  });

  protected readonly largest = computed(() => [...(this.figures()?.topJournals ?? [])].sort((a, b) => b.entries - a.entries));
  protected readonly most = computed(() => Math.max(1, this.largest()[0]?.entries ?? 1));
  protected readonly ranked = computed(() =>
    this.largest()
      .slice(0, RANKED)
      .map((j) => ({
        label: j.name,
        value: j.entries,
        text: n(j.entries),
        link: `/journals/${j.id}`,
        marked: j.usesRegistry,
        note: j.usesRegistry ? 'Uses DOME Registry' : undefined,
      })),
  );

  /** How much of the Registry the largest journals hold. */
  protected readonly spread = computed(() => {
    const s = this.figures();
    const top = this.largest();
    if (!s || !top.length) return null;
    const sum = (rows: typeof top) => rows.reduce((total, j) => total + j.entries, 0);
    const five = top.slice(0, 5);
    const next = top.slice(5);
    const others = Math.max(0, s.journals - top.length);
    const rest = Math.max(0, s.entries - sum(top));
    const share = (entries: number) => percent(entries / Math.max(1, s.entries));
    return [
      { key: 'five', label: plural(five.length, 'largest journal'), journals: five.length, entries: sum(five) },
      { key: 'next', label: `Next ${plural(next.length, 'journal')}`, journals: next.length, entries: sum(next) },
      { key: 'rest', label: others ? plural(others, 'other journal') : 'No listed journal', journals: others, entries: rest },
    ]
      .filter((part) => part.entries)
      .map((part) => ({ ...part, words: `${plural(part.entries, 'entry', 'entries')} (${share(part.entries)})` }));
  });

  protected readonly years = computed(() => everySplitYear(this.figures()?.authorshipByYear ?? []));
  protected readonly yearWords = computed(() => yearsSummary(this.years()));

  protected search(q: string): void {
    void this.router.navigate([], { queryParams: { q: q || null } });
  }

  protected goTo(skip: number): void {
    void this.router.navigate([], { queryParams: { skip: skip || null }, queryParamsHandling: 'merge', fragment: 'all-journals' });
  }
}
