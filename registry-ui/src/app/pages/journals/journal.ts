import { Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { errorStatus } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { EntryPage } from '../../core/api/types';
import { plural } from '../../core/dome/labels';
import { RegistryTitle } from '../../core/title.strategy';
import { SectionCards } from '../../shared/charts/section-cards';
import { percent } from '../../shared/charts/shares';
import { SplitBar } from '../../shared/charts/split-bar';
import { StackedYears } from '../../shared/charts/stacked-years';
import { yearsSummary } from '../../shared/charts/summaries';
import { everySplitYear } from '../../shared/charts/years';
import { EntryList } from '../../shared/entry-list';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Pager } from '../../shared/pager';
import { StatTile } from '../../shared/stat-tile';
import { journalLogo } from './logos';
import { observatoryLink } from './observatory';

const LIMIT = 10;

@Component({
  selector: 'app-journal',
  imports: [EntryList, LoadError, Loading, Pager, RouterLink, SectionCards, SplitBar, StackedYears, StatTile],
  templateUrl: './journal.html',
  styleUrl: './journal.scss',
})
export class JournalPage {
  private readonly api = inject(EntriesApi);
  private readonly title = inject(RegistryTitle);
  readonly id = input.required<string>();
  protected readonly logo = computed(() => journalLogo(this.id()));

  protected readonly limit = LIMIT;
  protected readonly skip = signal(0);
  protected readonly plural = plural;
  protected readonly status = errorStatus;
  protected readonly observatoryLink = observatoryLink;

  protected readonly journal = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.journal(params),
  });
  protected readonly stats = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.journalStats(params),
  });
  protected readonly entries = rxResource({
    params: () => ({ journal: this.id(), skip: this.skip() }),
    stream: ({ params }) => this.api.list({ ...params, sort: 'newest', limit: LIMIT }),
  });

  /** Keeps the list on the screen while the next page of it loads. */
  protected readonly page = linkedSignal<{ id: string; value: EntryPage | undefined }, EntryPage | undefined>({
    source: () => ({ id: this.id(), value: this.entries.hasValue() ? this.entries.value() : undefined }),
    computation: ({ id, value }, previous) => value ?? (previous?.source.id === id ? previous.value : undefined),
  });

  protected readonly tiles = computed(() => {
    const s = this.stats.hasValue() ? this.stats.value() : null;
    const held = s === null || s.entries > 0;
    return [
      { icon: 'documentation', value: s && s.entries.toLocaleString('en-GB'), label: s?.entries === 1 ? 'published entry' : 'published entries' },
      { icon: 'chart-bar', value: s && (held ? s.meanScore.toFixed(1) : 'None'), label: 'of 21 fields reported on average' },
      { icon: 'chart-pie', value: s && (held ? percent(s.authorship.ai / s.entries) : 'None'), label: 'AI assisted' },
    ];
  });
  protected readonly years = computed(() => (this.stats.hasValue() ? everySplitYear(this.stats.value().byYear) : []));
  protected readonly yearWords = computed(() => yearsSummary(this.years()));

  constructor() {
    effect(() => this.title.set(this.journal.hasValue() ? this.journal.value().name : 'Journal'));
  }
}
