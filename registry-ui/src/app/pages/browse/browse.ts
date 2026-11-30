import { Component, computed, inject, input, linkedSignal, numberAttribute, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { EntryPage } from '../../core/api/types';
import { val } from '../../core/dom';
import { plural } from '../../core/dome/labels';
import { EntryList } from '../../shared/entry-list';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Pager } from '../../shared/pager';

const LIMIT = 20;
const SORTS = [
  { id: 'newest', label: 'Newest first' },
  { id: 'score', label: 'Most fields reported' },
  { id: 'title', label: 'Title' },
];
/** Journals shown before the "all journals" list. */
const TOP = 6;

/** The address holds every filter, so a search can be shared, bookmarked and gone back to. */
@Component({
  selector: 'app-browse',
  imports: [EntryList, LoadError, Loading, Pager],
  templateUrl: './browse.html',
  styleUrl: './browse.scss',
})
export class Browse {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);

  readonly q = input('');
  readonly journal = input('');
  readonly year = input('');
  readonly ai = input('');
  readonly minScore = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });
  readonly sort = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });

  protected readonly limit = LIMIT;
  protected readonly sorts = SORTS;
  protected readonly scores = [5, 10, 15, 18];
  protected readonly filtersOpen = signal(false);
  protected readonly allJournals = signal(false);
  protected readonly val = val;
  protected readonly plural = plural;

  private readonly query = computed(() => ({
    q: this.q() ?? '',
    journal: this.journal() ?? '',
    year: this.year() ?? '',
    ai: this.ai() ?? '',
    minScore: this.minScore() || null,
    sort: this.sort() || 'newest',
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

  protected readonly journals = computed(() => {
    const all = this.page()?.facets.journals ?? [];
    if (this.allJournals()) return all;
    return all.filter((j, i) => i < TOP || j.id === this.journal());
  });
  protected readonly moreJournals = computed(
    () => (this.page()?.facets.journals.length ?? 0) > this.journals().length,
  );

  protected readonly chips = computed(() => {
    const chips: { key: string; label: string }[] = [];
    if (this.q()) chips.push({ key: 'q', label: `Words: ${this.q()}` });
    if (this.journal()) {
      const name = this.page()?.facets.journals.find((j) => j.id === this.journal())?.name;
      chips.push({ key: 'journal', label: `Journal: ${name ?? this.journal()}` });
    }
    if (this.year()) chips.push({ key: 'year', label: `Year: ${this.year()}` });
    if (this.ai() === 'true') chips.push({ key: 'ai', label: 'Drafted with DOME Copilot' });
    if (this.ai() === 'false') chips.push({ key: 'ai', label: 'Written by people' });
    if (this.minScore()) chips.push({ key: 'minScore', label: `At least ${this.minScore()} fields` });
    return chips;
  });

  protected readonly filterCount = computed(() => this.chips().filter((c) => c.key !== 'q').length);

  protected readonly range = computed(() => {
    const page = this.page();
    if (!page || !page.total) return 'No entries found';
    const first = page.skip + 1;
    const last = Math.min(page.skip + page.limit, page.total);
    return page.total <= page.limit
      ? plural(page.total, 'entry', 'entries')
      : `${first} to ${last} of ${page.total.toLocaleString('en-GB')} entries`;
  });

  /** A changed filter starts again from the first page. */
  protected set(changes: Record<string, string | number | null>): void {
    const clean = Object.fromEntries(
      Object.entries(changes).map(([key, value]) => [key, value === '' || value === 0 ? null : value]),
    );
    void this.router.navigate([], {
      queryParams: { skip: null, ...clean },
      queryParamsHandling: 'merge',
    });
  }

  protected remove(key: string): void {
    this.set({ [key]: null });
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
