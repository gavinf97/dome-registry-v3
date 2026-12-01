import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, numberAttribute, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { map, of } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { EntriesApi } from '../../core/api/entries.api';
import { Journal, QueuePage } from '../../core/api/types';
import { val } from '../../core/dom';
import { flagLabel, plural } from '../../core/dome/labels';
import { plainLine } from '../../core/dome/markdown';
import { JournalPicker } from '../../shared/journal-picker';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { Pager } from '../../shared/pager';
import { StateTag } from '../../shared/state-tag';
import { StateTab, StateTabs, stateTab } from '../../shared/state-tabs';

const LIMIT = 25;
const STATES = ['submitted', 'published', 'draft', 'rejected', 'removed'];

/** Every entry of the Registry, in every state. */
@Component({
  selector: 'app-admin-entries',
  imports: [DatePipe, JournalPicker, LoadError, Loading, PageBand, Pager, RouterLink, StateTabs, StateTag],
  template: `
    <app-page-band icon="list" heading="Entries" text="Every entry of the Registry, in every state">
      <a action class="button" routerLink="/queue">
        <i class="icon icon-common icon-reviewed-data" aria-hidden="true"></i> Review queue
      </a>
    </app-page-band>
    <div class="page">
      <app-state-tabs label="Entries by state" [tabs]="tabs()" [active]="state()" />

      <form role="search" aria-label="Entries" class="filter-row" (submit)="search($event, text.value)">
        <div class="field">
          <label for="entries-q">Title, DOI or entry id</label>
          <input #text id="entries-q" type="search" class="input" [value]="q() ?? ''" />
        </div>
        <div class="field">
          <label for="entries-journal">Journal</label>
          <app-journal-picker inputId="entries-journal" [initial]="journalName()" (picked)="pickJournal($event)" />
        </div>
        <div class="field">
          <label for="entries-flagged">Notice</label>
          <select id="entries-flagged" class="input" (change)="set({ flagged: val($event) })">
            <option value="" [selected]="!flagged()">With or without</option>
            <option value="true" [selected]="flagged() === 'true'">With a notice{{ noticeCount() }}</option>
            <option value="false" [selected]="flagged() === 'false'">Without a notice</option>
          </select>
        </div>
        <div class="field">
          <label for="entries-sort">Sort by</label>
          <select id="entries-sort" class="input" (change)="set({ sort: val($event) })">
            <option value="" [selected]="!sort()">Last changed</option>
            <option value="waiting" [selected]="sort() === 'waiting'">Waiting longest</option>
            <option value="score" [selected]="sort() === 'score'">Most fields reported</option>
            <option value="title" [selected]="sort() === 'title'">Title</option>
          </select>
        </div>
        <button type="submit" class="button button-search">Search</button>
      </form>

      <section aria-label="Entries">
        <div class="count-line">
          <p role="status">{{ page() ? plural(page()!.total, 'entry', 'entries') : 'Loading' }}</p>
          @if (filters().length) {
            <ul class="chips">
              @for (f of filters(); track f.key) {
                <li>
                  <button type="button" class="chip" (click)="clear(f.key)">
                    {{ f.text }} <i class="icon icon-common icon-times" aria-hidden="true"></i><span class="visually-hidden">, remove this filter</span>
                  </button>
                </li>
              }
            </ul>
          }
        </div>

        @if (entries.error()) {
          <app-load-error [error]="entries.error()" (retry)="entries.reload()" />
        } @else if (page(); as p) {
          @if (p.items.length) {
            <div class="rows-wrap" [class.is-loading]="entries.isLoading()">
              <table class="table rows" role="table">
                <caption class="visually-hidden">Entries</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">Entry</th>
                    <th role="columnheader" scope="col">State</th>
                    <th role="columnheader" scope="col">Owner</th>
                    <th role="columnheader" scope="col">Reported</th>
                    <th role="columnheader" scope="col">Last changed</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  @for (e of p.items; track e.id) {
                    <tr role="row">
                      <th role="rowheader" scope="row">
                        <a class="open" [routerLink]="['/reviewing', e.id]">{{ plain(e.title) || 'Untitled entry' }}</a>
                        <span class="muted small thin under"
                          >{{ e.journalRef?.name || e.journal || 'No journal' }}{{ e.year ? ', ' + e.year : '' }}, {{ e.id }}</span
                        >
                        @if (e.removalRequested; as request) {
                          <span class="small thin under">Asks for removal: {{ request.reason }}</span>
                        }
                      </th>
                      <td role="cell" class="plain">
                        <span class="marks">
                          <app-state-tag [state]="e.status" />
                          @if (e.flag; as flag) {
                            <span class="state is-danger"
                              ><i class="icon icon-common icon-flag" aria-hidden="true"></i> {{ flagLabel(flag.kind) }}</span
                            >
                          }
                          @if (e.removalRequested) {
                            <span class="state is-danger"
                              ><i class="icon icon-common icon-flag" aria-hidden="true"></i> Removal requested</span
                            >
                          }
                          @if (e.status === 'submitted') {
                            <span class="small">{{ e.waitingDays < 1 ? 'Arrived today' : 'Waiting ' + plural(e.waitingDays, 'day') }}</span>
                          }
                        </span>
                      </td>
                      <td role="cell" data-label="Owner">
                        @if (e.submitter; as person) {
                          <a class="above" [routerLink]="['/admin/accounts', person.id]">{{ person.name }}</a>
                        } @else {
                          <span class="muted">None</span>
                        }
                      </td>
                      <td role="cell" data-label="Reported" class="nowrap">
                        <span>{{ e.score.total }} of {{ e.score.max }}</span>
                      </td>
                      <td role="cell" data-label="Last changed" class="nowrap">
                        <time [attr.datetime]="e.updatedAt">{{ e.updatedAt | date: 'd MMM y' }}</time>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <app-pager [total]="p.total" [skip]="p.skip" [limit]="p.limit" (skipChange)="go($event)" />
          } @else {
            <div class="empty"><p>No entry matches.</p></div>
          }
        } @else {
          <app-loading label="Loading entries" [count]="4" />
        }
      </section>
    </div>
  `,
  styleUrl: './rows.scss',
  styles: `
    .under {
      display: block;
      color: var(--dome-muted);
    }
    .marks {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-1);
    }
    .above {
      position: relative;
      z-index: 1;
    }
    td:has(.marks) {
      min-width: 10.5rem;
    }
  `,
})
export class AdminEntries {
  private readonly api = inject(AdminApi);
  private readonly publicApi = inject(EntriesApi);
  private readonly router = inject(Router);
  readonly q = input('');
  readonly state = input('', { transform: (v: string | undefined) => v ?? '' });
  readonly flagged = input('');
  readonly journal = input('');
  readonly owner = input('');
  readonly sort = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });

  protected readonly val = val;
  protected readonly plural = plural;
  protected readonly plain = plainLine;
  protected readonly flagLabel = flagLabel;

  protected readonly entries = rxResource({
    params: () => ({
      q: this.q(),
      state: this.state(),
      flagged: this.flagged(),
      journal: this.journal(),
      owner: this.owner(),
      sort: this.sort(),
      skip: this.skip(),
      limit: LIMIT,
    }),
    stream: ({ params }) => this.api.entries(params),
  });
  protected readonly page = linkedSignal<QueuePage | undefined, QueuePage | undefined>({
    source: () => (this.entries.hasValue() ? this.entries.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });

  /** The counts of the states, for the other filters in use. Every entry has one state. */
  protected readonly tabs = computed<StateTab[]>(() => {
    const counts = this.page()?.counts;
    const of = (id: string): number | null => (counts ? (counts[id] ?? 0) : null);
    const all = counts ? STATES.reduce((n, s) => n + (counts[s] ?? 0), 0) : null;
    return [
      { id: '', label: 'All states', icon: 'list', tone: 'is-navy', count: all },
      ...STATES.map((id) => stateTab(id, of(id))),
      { id: 'removal_requested', label: 'Removal requested', icon: 'flag', tone: 'is-danger', count: of('removal_requested') },
    ];
  });
  protected readonly noticeCount = computed(() => {
    const n = this.page()?.counts['flagged'];
    return n === undefined ? '' : ` (${n})`;
  });

  /** The address holds ids, so their names are looked up once for the filters. */
  private readonly picked = signal<Journal | null>(null);
  private readonly journalFound = rxResource({
    params: () => this.journal() || undefined,
    stream: ({ params }) =>
      this.picked()?.id === params ? of(this.picked()!.name)
      : params === 'none' ? of('No journal')
      : this.publicApi.journal(params).pipe(map((j) => j.name)),
  });
  private readonly ownerFound = rxResource({
    params: () => this.owner() || undefined,
    stream: ({ params }) => this.api.account(params).pipe(map((r) => r.account.name)),
  });
  protected readonly journalName = computed(() =>
    this.journal() ? (this.journalFound.hasValue() ? this.journalFound.value() : this.journal()) : '',
  );
  protected readonly filters = computed(() => {
    const list: { key: 'q' | 'journal' | 'owner' | 'flagged'; text: string }[] = [];
    if (this.q()) list.push({ key: 'q', text: `Words: ${this.q()}` });
    if (this.owner())
      list.push({ key: 'owner', text: `Owner: ${this.ownerFound.hasValue() ? this.ownerFound.value() : this.owner()}` });
    if (this.journal()) list.push({ key: 'journal', text: `Journal: ${this.journalName()}` });
    if (this.flagged()) list.push({ key: 'flagged', text: this.flagged() === 'true' ? 'With a notice' : 'Without a notice' });
    return list;
  });

  protected set(changes: Record<string, string | null>): void {
    const clean = Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, value || null]));
    void this.router.navigate([], { queryParams: { skip: null, ...clean }, queryParamsHandling: 'merge' });
  }

  protected clear(key: string): void {
    this.set({ [key]: null });
  }

  protected go(skip: number): void {
    void this.router.navigate([], { queryParams: { skip: skip || null }, queryParamsHandling: 'merge' });
  }

  protected search(event: Event, q: string): void {
    event.preventDefault();
    this.set({ q: q.trim() });
  }

  protected pickJournal(journal: Journal | null): void {
    if (!journal) return;
    this.picked.set(journal);
    this.set({ journal: journal.id });
  }
}
