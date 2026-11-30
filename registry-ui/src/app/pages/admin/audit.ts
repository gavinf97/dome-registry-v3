import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, numberAttribute, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { AdminApi } from '../../core/api/admin.api';
import { AuditEvent, Page } from '../../core/api/types';
import { KNOWN_ACTIONS, actionLabel, detailLine, roleLabel } from '../../core/dome/labels';
import { pathLabel } from '../../core/dome/fields';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Pager } from '../../shared/pager';
import { AccountPicker } from './account-picker';

@Component({
  selector: 'app-audit',
  imports: [AccountPicker, DatePipe, LoadError, Loading, Pager, RouterLink],
  template: `
    <div class="work-head">
      <h1>Audit</h1>
      <p>Every recorded action. Each event is chained to the one before it, so a changed row shows.</p>
    </div>
    <form role="search" class="filters" (submit)="search($event, streamBox.value, actionBox.value)">
      <div class="field">
        <label for="a-stream">Entry id or stream</label>
        <input #streamBox id="a-stream" class="input" [value]="stream() ?? ''" />
      </div>
      <div class="field">
        <label for="a-actor">Person</label>
        <app-account-picker inputId="a-actor" (picked)="person.set($event)" />
      </div>
      <div class="field">
        <label for="a-action">Action</label>
        <select #actionBox id="a-action" class="input">
          <option value="" [selected]="!action()">Any action</option>
          @for (known of actions; track known[0]) {
            <option [value]="known[0]" [selected]="action() === known[0]">{{ known[1] }}</option>
          }
        </select>
      </div>
      <button type="submit" class="button">Show</button>
    </form>
    @if (stream() || actor() || action()) {
      <p>
        <button type="button" class="link-button" (click)="set({ stream: null, actor: null, action: null, skip: null })">
          Clear the filters
        </button>
      </p>
    }

    @if (audit.error()) {
      <app-load-error [error]="audit.error()" (retry)="audit.reload()" />
    } @else if (page(); as p) {
      @if (broken().length) {
        <div class="notice is-danger" role="alert">
          <h2>A chain does not match its checks</h2>
          <p>
            Streams on this page: {{ broken().join(', ') }}. A row may have been changed outside the Registry. Keep the
            database as it is and tell the maintainer.
          </p>
        </div>
      } @else if (p.items.length) {
        <p><span class="state is-positive">Chain intact</span> for every event on this page.</p>
      }
      @if (p.items.length) {
        <div class="table-wrap" tabindex="0" role="region" aria-label="Audit events">
          <table class="table">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Action</th>
                <th scope="col">By</th>
                <th scope="col">Stream</th>
                <th scope="col">Details</th>
                <th scope="col">Chain</th>
              </tr>
            </thead>
            <tbody>
              @for (e of p.items; track e.stream + e.seq) {
                <tr>
                  <td class="nowrap">{{ e.at | date: 'd MMM y, HH:mm' }}</td>
                  <td>{{ label(e.action) }}</td>
                  <td>{{ e.actor?.name ?? 'The Registry' }}<br /><span class="muted">{{ role(e.role) }}</span></td>
                  <td>
                    @if (e.entry) {
                      <a [routerLink]="['/reviewing', e.entry]"><code>{{ e.entry }}</code></a>
                    } @else {
                      <code>{{ e.stream }}</code>
                    }
                  </td>
                  <td class="details">
                    {{ e.reason ?? detail(e.detail) }}
                    @if (e.changedFields.length) {
                      <span class="muted">{{ fields(e) }}</span>
                    }
                  </td>
                  <td>
                    <span class="state" [class.is-positive]="e.intact" [class.is-danger]="!e.intact">
                      {{ e.intact ? 'Intact' : 'Broken' }}
                    </span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <app-pager [total]="p.total" [skip]="p.skip" [limit]="p.limit" (skipChange)="set({ skip: $event || null })" />
      } @else {
        <div class="empty"><p>No event matches.</p></div>
      }
    } @else {
      <app-loading label="Loading events" />
    }
  `,
  styles: `
    .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: 0 var(--space-4);
      margin-bottom: var(--space-4);
    }
    .filters .field {
      flex: 1 1 11rem;
    }
    .filters .button {
      margin-bottom: var(--space-5);
    }
    .details {
      min-width: 14rem;
    }
  `,
})
export class Audit {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  readonly stream = input('');
  readonly actor = input('');
  readonly action = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });

  protected readonly label = actionLabel;
  protected readonly detail = detailLine;
  protected readonly actions = KNOWN_ACTIONS;
  /** The API takes an account id here, so the person is chosen from a list. */
  protected readonly person = signal<{ id: string; name: string } | null>(null);
  protected readonly role = roleLabel;

  protected readonly audit = rxResource({
    params: () => ({
      stream: this.stream(),
      actor: this.actor(),
      action: this.action(),
      skip: this.skip(),
      limit: 50,
    }),
    stream: ({ params }) => this.api.audit(params),
  });
  protected readonly page = linkedSignal<Page<AuditEvent> | undefined, Page<AuditEvent> | undefined>({
    source: () => (this.audit.hasValue() ? this.audit.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly broken = computed(() => [
    ...new Set((this.page()?.items ?? []).filter((e) => !e.intact).map((e) => e.entry ?? e.stream)),
  ]);

  protected fields(event: AuditEvent): string {
    return event.changedFields.map(pathLabel).join(', ');
  }

  protected set(queryParams: Record<string, string | number | null>): void {
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge' });
  }

  protected search(event: Event, stream: string, action: string): void {
    event.preventDefault();
    this.set({
      stream: stream.trim() || null,
      actor: this.person()?.id ?? null,
      action: action || null,
      skip: null,
    });
  }
}
