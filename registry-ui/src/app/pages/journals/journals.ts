import { Component, inject, input, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { Journal } from '../../core/api/types';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';

@Component({
  selector: 'app-journals',
  imports: [LoadError, Loading, RouterLink],
  templateUrl: './journals.html',
  styleUrl: './journals.scss',
})
export class Journals {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);
  readonly q = input('');

  protected readonly found = rxResource({
    params: () => this.q() ?? '',
    stream: ({ params }) => this.api.journals(params, 50),
  });
  protected readonly journals = linkedSignal<Journal[] | undefined, Journal[] | undefined>({
    source: () => (this.found.hasValue() ? this.found.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });

  protected search(event: Event, q: string): void {
    event.preventDefault();
    void this.router.navigate([], { queryParams: { q: q.trim() || null } });
  }
}
