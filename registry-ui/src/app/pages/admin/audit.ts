import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, numberAttribute, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { AuditEvent, Page } from '../../core/api/types';
import { KNOWN_ACTIONS, actionLabel, detailLine, roleLabel } from '../../core/dome/labels';
import { pathLabel } from '../../core/dome/fields';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { Pager } from '../../shared/pager';
import { AccountPicker } from './account-picker';
import { streamLink } from './activity-list';

@Component({
  selector: 'app-audit',
  imports: [AccountPicker, DatePipe, LoadError, Loading, PageBand, Pager, RouterLink],
  template: `
    <app-page-band icon="history" heading="Audit" text="The full record of actions on the Registry" />
    <div class="page">
      <form role="search" aria-label="Audit events" class="filter-row" (submit)="search($event, streamBox.value, actionBox.value, fromBox.value, toBox.value)">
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
        <div class="field">
          <label for="a-from">From</label>
          <input #fromBox id="a-from" type="date" class="input" [value]="from() ?? ''" />
        </div>
        <div class="field">
          <label for="a-to">To</label>
          <input #toBox id="a-to" type="date" class="input" [value]="to() ?? ''" />
        </div>
        <button type="submit" class="button button-search">Show</button>
      </form>
      @if (filtered()) {
        <div class="count-line">
          @if (actor()) {
            <ul class="chips">
              <li>
                <button type="button" class="chip" (click)="set({ actor: null, skip: null })">
                  Person: {{ personName() }} <i class="icon icon-common icon-times" aria-hidden="true"></i><span class="visually-hidden">, remove this filter</span>
                </button>
              </li>
            </ul>
          }
          <button type="button" class="link-button" (click)="set({ stream: null, actor: null, action: null, from: null, to: null, skip: null })">
            Clear the filters
          </button>
        </div>
      }

      @if (audit.error()) {
        <app-load-error [error]="audit.error()" (retry)="audit.reload()" />
      } @else if (page(); as p) {
        @if (broken().length) {
          <div class="notice is-danger" role="alert">
            <h2>A chain does not match its checks</h2>
            <p>
              Streams on this page: {{ broken().join(', ') }}. A row may have been changed outside the Registry, so leave the database as it is and tell the maintainer.
            </p>
          </div>
        } @else if (p.items.length) {
          <p><span class="state is-positive"><i class="icon icon-common icon-check-circle" aria-hidden="true"></i> Chain intact</span> for every event on this page.</p>
        }
        @if (p.items.length) {
          <div class="rows-wrap" [class.is-loading]="audit.isLoading()">
            <table class="table rows" role="table">
              <caption class="visually-hidden">Audit events</caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">Time</th>
                  <th role="columnheader" scope="col">Action</th>
                  <th role="columnheader" scope="col">By</th>
                  <th role="columnheader" scope="col">About</th>
                  <th role="columnheader" scope="col">Details</th>
                  <th role="columnheader" scope="col">Chain</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                @for (e of p.items; track e.stream + e.seq) {
                  <tr role="row">
                    <td role="cell" data-label="Time" class="nowrap"><time [attr.datetime]="e.at">{{ e.at | date: 'd MMM y, HH:mm' }}</time></td>
                    <td role="cell" data-label="Action"><strong>{{ label(e.action) }}</strong></td>
                    <td role="cell" data-label="By">
                      <span>
                        @if (e.actor; as person) {
                          <a [routerLink]="['/admin/accounts', person.id]">{{ person.name }}</a>
                        } @else {
                          The Registry
                        }
                        <br /><span class="muted">{{ role(e.role) }}</span>
                      </span>
                    </td>
                    <td role="cell" data-label="About">
                      @let place = about(e);
                      @if (place.link; as link) {
                        <a [routerLink]="link">{{ place.text }}</a>
                      } @else {
                        <code>{{ place.text }}</code>
                      }
                    </td>
                    <td role="cell" data-label="Details" class="details" [class.is-empty]="!e.reason && !detail(e.detail) && !e.changedFields.length">
                      <span>
                        {{ e.reason ?? detail(e.detail) }}
                        @if (e.changedFields.length) {
                          <span class="muted">{{ fields(e) }}</span>
                        }
                      </span>
                    </td>
                    <td role="cell" data-label="Chain">
                      <span class="state chain" [class.is-positive]="e.intact" [class.is-danger]="!e.intact">
                        <i class="icon icon-common" [class]="e.intact ? 'icon-check-circle' : 'icon-exclamation-triangle'" aria-hidden="true"></i>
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
    </div>
  `,
  styleUrl: './rows.scss',
  styles: `
    .chain {
      justify-self: start;
    }
    .details,
    code {
      overflow-wrap: anywhere;
    }
    @media (max-width: 767px) {
      .details.is-empty {
        display: none;
      }
    }
    @media (min-width: 992px) {
      .details {
        min-width: 14rem;
      }
    }
  `,
})
export class Audit {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  readonly stream = input('');
  readonly actor = input('');
  readonly action = input('');
  readonly from = input('');
  readonly to = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });

  protected readonly label = actionLabel;
  protected readonly detail = detailLine;
  protected readonly actions = KNOWN_ACTIONS;
  /** The API takes an account id here, so the person is chosen from a list. */
  protected readonly person = signal<{ id: string; name: string } | null>(null);
  protected readonly role = roleLabel;
  protected readonly about = streamLink;

  protected readonly audit = rxResource({
    params: () => ({
      stream: this.stream(),
      actor: this.actor(),
      action: this.action(),
      from: this.from(),
      to: this.to(),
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

  protected readonly filtered = computed(
    () => !!(this.stream() || this.actor() || this.action() || this.from() || this.to()),
  );
  /** The address holds an id, so the name is looked up for the filter. */
  private readonly named = rxResource({
    params: () => this.actor() || undefined,
    stream: ({ params }) => this.api.account(params).pipe(map((r) => r.account.name)),
  });
  protected readonly personName = computed(() => (this.named.hasValue() ? this.named.value() : this.actor()));

  protected fields(event: AuditEvent): string {
    return event.changedFields.map(pathLabel).join(', ');
  }

  protected set(queryParams: Record<string, string | number | null>): void {
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge' });
  }

  protected search(event: Event, stream: string, action: string, from: string, to: string): void {
    event.preventDefault();
    this.set({
      stream: stream.trim() || null,
      actor: this.person()?.id ?? (this.actor() || null),
      action: action || null,
      from: from || null,
      to: to || null,
      skip: null,
    });
  }
}
