import { Component, computed, inject, input, linkedSignal, numberAttribute, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { Authorship, EntryPage } from '../../core/api/types';
import { val } from '../../core/dom';
import { plural } from '../../core/dome/labels';
import { CopilotMark } from '../../shared/copilot-mark';
import { EntryList } from '../../shared/entry-list';
import { InfoTip } from '../../shared/info-tip';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { observatorySearch } from '../../shared/observatory';
import { Pager } from '../../shared/pager';
import { YearRange, Years } from '../../shared/year-range';

const LIMIT = 20;
const BEST = { id: 'relevance', label: 'Best match' };
const SORTS = [
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'score_high', label: 'Highest fields reported' },
  { id: 'score_low', label: 'Lowest fields reported' },
];
const AUTHORSHIPS: Record<Authorship, string> = {
  ai: 'AI assisted (DOME Copilot)',
  human: 'Manual (human)',
};

/** A year from the address, or null when it is anything else. */
function toYear(value: unknown): number | null {
  return typeof value === 'string' && /^\d{4}$/.test(value) ? Number(value) : null;
}

/** The address holds every filter, so a search can be shared, bookmarked and gone back to. */
@Component({
  selector: 'app-browse',
  imports: [CopilotMark, EntryList, InfoTip, LoadError, Loading, Pager, YearRange],
  templateUrl: './browse.html',
  styleUrl: './browse.scss',
})
export class Browse {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);

  readonly q = input('');
  readonly yearFrom = input(null, { transform: toYear });
  readonly yearTo = input(null, { transform: toYear });
  readonly authorship = input('');
  readonly sort = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });

  protected readonly limit = LIMIT;
  /** The best match comes first when there are words, and the newest entry when there are none. */
  protected readonly sorts = computed(() => (this.q() ? [BEST, ...SORTS] : SORTS));
  protected readonly order = computed(() => {
    const sorts = this.sorts();
    return sorts.find((s) => s.id === this.sort())?.id ?? sorts[0]!.id;
  });
  protected readonly filtersOpen = signal(false);
  protected readonly val = val;

  /** The order is put right, so an address with the ends swapped still works. */
  protected readonly years = computed(() => {
    const from = this.yearFrom();
    const to = this.yearTo();
    return from !== null && to !== null && from > to ? { from: to, to: from } : { from, to };
  });
  protected readonly kind = computed<Authorship | ''>(() => {
    const value = this.authorship();
    return value === 'ai' || value === 'human' ? value : '';
  });

  private readonly query = computed(() => ({
    q: this.q() ?? '',
    yearFrom: this.years().from,
    yearTo: this.years().to,
    authorship: this.kind(),
    sort: this.order(),
    skip: this.skip(),
    limit: LIMIT,
  }));

  protected readonly results = rxResource({
    params: () => this.query(),
    stream: ({ params }) => this.api.list(params),
  });

  /** Keeps the last page on screen while the next one loads. */
  protected readonly page = linkedSignal<EntryPage | undefined, EntryPage | undefined>({
    source: () => (this.results.hasValue() ? this.results.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });

  protected readonly bounds = computed<Years | null>(() => {
    const range = this.page()?.facets.yearRange;
    return range ? { from: Number(range.from), to: Number(range.to) } : null;
  });
  /** Years that are text, such as "Under review", have no place on the slider. */
  protected readonly yearCounts = computed(() =>
    (this.page()?.facets.years ?? []).map((y) => ({ year: Number(y.year), count: y.count })).filter((y) => Number.isInteger(y.year)),
  );
  protected readonly authorships = computed(() => {
    const counts = this.page()?.facets.authorship;
    const rows: { id: Authorship | ''; label: string; count: number | undefined }[] = [
      { id: '', label: 'All', count: counts && counts.ai + counts.human },
      { id: 'ai', label: AUTHORSHIPS.ai, count: counts?.ai },
      { id: 'human', label: AUTHORSHIPS.human, count: counts?.human },
    ];
    return rows;
  });

  protected readonly chips = computed(() => {
    const chips: { keys: string[]; label: string }[] = [];
    if (this.q()) chips.push({ keys: ['q'], label: `Words: ${this.q()}` });
    const { from, to } = this.years();
    const years =
      from !== null && to !== null ? (from === to ? `Year: ${from}` : `Years: ${from} to ${to}`) : from !== null ? `From ${from}` : to !== null ? `Up to ${to}` : '';
    if (years) chips.push({ keys: ['yearFrom', 'yearTo'], label: years });
    const kind = this.kind();
    if (kind) chips.push({ keys: ['authorship'], label: AUTHORSHIPS[kind] });
    return chips;
  });

  protected readonly also = computed(() =>
    this.q() ? new Intl.ListFormat('en-GB').format(this.page()?.search?.also ?? []) : '',
  );
  protected readonly observatory = computed(() => observatorySearch(this.q() ?? '', this.years().from, this.years().to));

  protected readonly filterCount = computed(() => this.chips().filter((c) => c.keys[0] !== 'q').length);

  protected readonly count = computed(() => {
    const page = this.page();
    if (!page) return this.results.error() ? 'Entries' : 'Loading entries';
    return page.total ? plural(page.total, 'entry', 'entries') : 'No entries found';
  });
  protected readonly range = computed(() => {
    const page = this.page();
    if (!page || page.total <= page.limit) return '';
    const last = Math.min(page.skip + page.limit, page.total);
    return `Showing ${(page.skip + 1).toLocaleString('en-GB')} to ${last.toLocaleString('en-GB')}`;
  });

  /** A changed filter starts again from the first page. */
  protected set(changes: Record<string, string | number | null>): void {
    const clean = Object.fromEntries(
      Object.entries(changes).map(([key, value]) => [key, value === '' || value === 0 ? null : value]),
    );
    void this.router.navigate([], {
      queryParams: { skip: null, ...clean },
      queryParamsHandling: 'merge',
      // The filters stay where they are under the pointer.
      scroll: 'manual',
    });
  }

  /** An end that stands at the edge of the record is no filter. */
  protected setYears({ from, to }: Years): void {
    const bounds = this.bounds();
    if (!bounds) return;
    this.set({ yearFrom: from > bounds.from ? from : null, yearTo: to < bounds.to ? to : null });
  }

  protected remove(keys: string[]): void {
    this.set(Object.fromEntries(keys.map((key) => [key, null])));
  }

  protected reset(): void {
    this.remove(['yearFrom', 'yearTo', 'authorship']);
  }

  protected sortBy(id: string): void {
    this.set({ sort: id === this.sorts()[0]!.id ? '' : id });
  }

  protected search(event: Event, q: string): void {
    event.preventDefault();
    this.set({ q: q.trim() });
  }

  protected clear(): void {
    void this.router.navigate([], { queryParams: this.sort() ? { sort: this.sort() } : {} });
  }

  protected goTo(skip: number): void {
    void this.router.navigate([], {
      queryParams: { skip: skip || null },
      queryParamsHandling: 'merge',
    });
  }
}
