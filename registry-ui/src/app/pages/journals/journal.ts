import { Component, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { errorStatus } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { EntryPage } from '../../core/api/types';
import { plural } from '../../core/dome/labels';
import { RegistryTitle } from '../../core/title.strategy';
import { EntryList } from '../../shared/entry-list';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Pager } from '../../shared/pager';

const LIMIT = 10;

@Component({
  selector: 'app-journal',
  imports: [EntryList, LoadError, Loading, Pager, RouterLink],
  templateUrl: './journal.html',
})
export class JournalPage {
  private readonly api = inject(EntriesApi);
  private readonly title = inject(RegistryTitle);
  readonly id = input.required<string>();

  protected readonly limit = LIMIT;
  protected readonly skip = signal(0);
  protected readonly plural = plural;
  protected readonly status = errorStatus;

  protected readonly journal = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.journal(params),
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

  constructor() {
    effect(() => this.title.set(this.journal.hasValue() ? this.journal.value().name : 'Journal'));
  }
}
