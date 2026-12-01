import { Component, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { errorMessage } from '../../core/api/api-error';
import { AdminJournal, JournalKind } from '../../core/api/types';
import { val } from '../../core/dom';
import { plural } from '../../core/dome/labels';
import { Fold } from '../../shared/fold';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';

@Component({
  selector: 'app-admin-journals',
  imports: [Fold, LoadError, Loading, PageBand, RouterLink],
  template: `
    <app-page-band icon="book" heading="Journals" text="Journals without an active team are reviewed by DOME admins" />
    <div class="page">
      <form role="search" aria-label="Journals" class="filter-row" (submit)="search($event, text.value)">
        <div class="field">
          <label for="journal-q">Name or ISSN</label>
          <input #text id="journal-q" type="search" class="input" [value]="q() ?? ''" />
        </div>
        <div class="field">
          <label for="journal-team">Team</label>
          <select id="journal-team" class="input" (change)="set({ active: val($event) || null })">
            <option value="" [selected]="!active()">Any</option>
            <option value="true" [selected]="active() === 'true'">Team started</option>
            <option value="false" [selected]="active() === 'false'">No team</option>
          </select>
        </div>
        <button type="submit" class="button button-search">Search</button>
      </form>
      @if (journals.error()) {
        <app-load-error [error]="journals.error()" (retry)="journals.reload()" />
      } @else if (list(); as rows) {
        @if (rows.length) {
          <p class="count" role="status">{{ rows.length < limit ? plural(rows.length, 'journal') : 'The first ' + limit + ' journals' }}</p>
          <div class="rows-wrap" [class.is-loading]="journals.isLoading()">
            <table class="table rows" role="table">
              <caption class="visually-hidden">Journals</caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">Journal</th>
                  <th role="columnheader" scope="col">ISSN</th>
                  <th role="columnheader" scope="col">Team</th>
                  <th role="columnheader" scope="col" class="num">Entries</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                @for (j of rows; track j.id) {
                  <tr role="row">
                    <th role="rowheader" scope="row"><a class="open" [routerLink]="['/admin/journals', j.id]">{{ j.name }}</a></th>
                    <td role="cell" data-label="ISSN"><span>{{ j.issns.join(', ') || 'None' }}</span></td>
                    <td role="cell" data-label="Team">
                      @if (j.active) {
                        <span class="team"><i class="icon icon-common icon-check-circle" aria-hidden="true"></i> Started</span>
                      } @else {
                        <span class="muted">No team</span>
                      }
                    </td>
                    <td role="cell" data-label="Entries" class="num"><span>{{ j.entries }}</span></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="empty"><p>No journal matches.</p></div>
        }
      } @else {
        <app-loading label="Loading journals" />
      }

      <app-fold title="Add a journal or conference" hint="For a title the list does not hold">
        <form class="measure" (submit)="add($event)">
          <div class="field">
            <label for="new-name">Name</label>
            <input id="new-name" class="input" [value]="name()" (input)="name.set(val($event))" />
          </div>
          <div class="field">
            <label for="new-issn">ISSNs, separated by commas (optional)</label>
            <input id="new-issn" class="input" [value]="issns()" (input)="issns.set(val($event))" />
          </div>
          <div class="field">
            <label for="new-kind">Kind</label>
            <select id="new-kind" class="input input-narrow" (change)="setKind(val($event))">
              @for (k of kinds; track k.id) {
                <option [value]="k.id" [selected]="kind() === k.id">{{ k.label }}</option>
              }
            </select>
          </div>
          @if (message()) {
            <p role="status">{{ message() }}</p>
          }
          <button type="submit" class="button button-small">Add</button>
        </form>
      </app-fold>
    </div>
  `,
  styleUrl: './rows.scss',
  styles: `
    .count {
      margin-bottom: var(--space-3);
      color: var(--dome-navy);
      font-weight: 700;
    }
    .team {
      color: var(--dome-positive);
      font-weight: 700;
      white-space: nowrap;
    }
  `,
})
export class AdminJournals {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  readonly q = input('');
  readonly active = input('');

  protected readonly val = val;
  protected readonly plural = plural;
  protected readonly limit = 100;
  protected readonly kinds: { id: JournalKind; label: string }[] = [
    { id: 'journal', label: 'Journal' },
    { id: 'preprint', label: 'Preprint server' },
    { id: 'other', label: 'Conference or other' },
  ];
  protected readonly name = signal('');
  protected readonly issns = signal('');
  protected readonly kind = signal<JournalKind>('journal');
  protected readonly message = signal('');

  protected readonly journals = rxResource({
    params: () => ({ q: this.q(), active: this.active(), limit: this.limit }),
    stream: ({ params }) => this.api.journals(params),
  });
  protected readonly list = linkedSignal<AdminJournal[] | undefined, AdminJournal[] | undefined>({
    source: () => (this.journals.hasValue() ? this.journals.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });

  protected setKind(value: string): void {
    this.kind.set(this.kinds.find((k) => k.id === value)?.id ?? 'journal');
  }

  protected set(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge' });
  }

  protected search(event: Event, q: string): void {
    event.preventDefault();
    this.set({ q: q.trim() || null });
  }

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.name().trim()) {
      this.message.set('Give the name.');
      return;
    }
    try {
      const issns = this.issns().split(',').map((s) => s.trim()).filter(Boolean);
      const journal = await firstValueFrom(
        this.api.addJournal({ name: this.name().trim(), issns, kind: this.kind() }),
      );
      await this.router.navigate(['/admin/journals', journal.id]);
    } catch (error) {
      this.message.set(errorMessage(error));
    }
  }
}
