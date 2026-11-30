import { Component, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { errorMessage } from '../../core/api/api-error';
import { AdminJournal, JournalKind } from '../../core/api/types';
import { checked, val } from '../../core/dom';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';

@Component({
  selector: 'app-admin-journals',
  imports: [LoadError, Loading, RouterLink],
  template: `
    <div class="work-head">
      <h1>Journals</h1>
      <p>A journal with an active team reviews its own entries. All others come to DOME admins.</p>
    </div>
    <form role="search" class="field measure" (submit)="search($event, text.value)">
      <label for="journal-q">Name or ISSN</label>
      <div class="input-row">
        <input #text id="journal-q" type="search" class="input" [value]="q() ?? ''" />
        <button type="submit" class="button">Search</button>
      </div>
    </form>
    <div class="choice">
      <input
        type="checkbox"
        id="only-active"
        [checked]="active() === 'true'"
        (change)="set({ active: checked($event) ? 'true' : null })"
      />
      <label for="only-active">Only journals with an active team</label>
    </div>
    @if (journals.error()) {
      <app-load-error [error]="journals.error()" (retry)="journals.reload()" />
    } @else if (list(); as rows) {
      @if (rows.length) {
        <div class="table-wrap" tabindex="0" role="region" aria-label="Journals">
          <table class="table">
            <thead>
              <tr>
                <th scope="col">Journal</th>
                <th scope="col">ISSN</th>
                <th scope="col">Team</th>
                <th scope="col" class="num">Entries</th>
              </tr>
            </thead>
            <tbody>
              @for (j of rows; track j.id) {
                <tr>
                  <th scope="row"><a [routerLink]="['/admin/journals', j.id]">{{ j.name }}</a></th>
                  <td>{{ j.issns.join(', ') }}</td>
                  <td>{{ j.active ? 'Active' : 'No team' }}</td>
                  <td class="num">{{ j.entries }}</td>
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

    <details>
      <summary>Add a journal or conference</summary>
      <form class="measure add" (submit)="add($event)">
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
    </details>
  `,
  styles: `
    .add {
      margin-top: var(--space-4);
    }
  `,
})
export class AdminJournals {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  readonly q = input('');
  readonly active = input('');

  protected readonly val = val;
  protected readonly checked = checked;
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
    params: () => ({ q: this.q(), active: this.active(), limit: 100 }),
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
