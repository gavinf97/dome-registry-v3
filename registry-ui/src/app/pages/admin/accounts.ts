import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, numberAttribute } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { AccountApi } from '../../core/api/account.api';
import { AdminApi } from '../../core/api/admin.api';
import { AdminAccount, Page } from '../../core/api/types';
import { val } from '../../core/dom';
import { plural } from '../../core/dome/labels';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { Pager } from '../../shared/pager';
import { RoleMarks } from './role-marks';

@Component({
  selector: 'app-accounts',
  imports: [DatePipe, LoadError, Loading, PageBand, Pager, RoleMarks, RouterLink],
  template: `
    <app-page-band icon="users" heading="Accounts" text="Open a person to see their logins, give or end a curator role, or suspend the account" />
    <div class="page">
      <form role="search" aria-label="Accounts" class="filter-row" (submit)="search($event, text.value)">
        <div class="field">
          <label for="account-q">Name, email or ORCID iD</label>
          <input #text id="account-q" type="search" class="input" [value]="q() ?? ''" />
        </div>
        <div class="field">
          <label for="account-role">Role</label>
          <select id="account-role" class="input" (change)="set({ role: val($event) })">
            <option value="" [selected]="!role()">All people</option>
            <option value="admin" [selected]="role() === 'admin'">DOME admins</option>
            <option value="curator" [selected]="role() === 'curator'">Curators</option>
          </select>
        </div>
        <div class="field">
          <label for="account-provider">Login</label>
          <select id="account-provider" class="input" (change)="set({ provider: val($event) })">
            <option value="" [selected]="!provider()">Any login</option>
            @for (p of providerChoices(); track p.id) {
              <option [value]="p.id" [selected]="provider() === p.id">{{ p.label }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="account-state">State</label>
          <select id="account-state" class="input" (change)="set({ suspended: val($event) })">
            <option value="" [selected]="!suspended()">Any state</option>
            <option value="false" [selected]="suspended() === 'false'">Active</option>
            <option value="true" [selected]="suspended() === 'true'">Suspended</option>
          </select>
        </div>
        <div class="field">
          <label for="account-sort">Sort by</label>
          <select id="account-sort" class="input" (change)="set({ sort: val($event) })">
            <option value="" [selected]="!sort()">Name</option>
            <option value="newest" [selected]="sort() === 'newest'">Newest</option>
            <option value="last_login" [selected]="sort() === 'last_login'">Last sign in</option>
          </select>
        </div>
        <button type="submit" class="button button-search">Search</button>
      </form>

      @if (accounts.error()) {
        <app-load-error [error]="accounts.error()" (retry)="accounts.reload()" />
      } @else if (page(); as p) {
        <div class="count-line">
          <p role="status">{{ plural(p.total, 'account') }}</p>
          @if (filtered()) {
            <button type="button" class="link-button" (click)="clear()">Clear the filters</button>
          }
        </div>
        @if (p.items.length) {
          <div class="rows-wrap" [class.is-loading]="accounts.isLoading()">
            <table class="table rows" role="table">
              <caption class="visually-hidden">Accounts</caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">Name</th>
                  <th role="columnheader" scope="col">Roles</th>
                  <th role="columnheader" scope="col">Logins</th>
                  <th role="columnheader" scope="col" class="num">Entries</th>
                  <th role="columnheader" scope="col">Last sign in</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                @for (a of p.items; track a.id) {
                  <tr role="row">
                    <th role="rowheader" scope="row">
                      <a class="open" [routerLink]="['/admin/accounts', a.id]">{{ a.name }}</a>
                      @if (a.suspended) {
                        <span class="state is-danger"><i class="icon icon-common icon-lock" aria-hidden="true"></i> Suspended</span>
                      }
                      @if (a.email || a.orcid) {
                        <span class="small thin under">{{ a.email ?? a.orcid }}{{ a.email && !a.emailConfirmed ? ', not confirmed' : '' }}</span>
                      }
                    </th>
                    <td role="cell" class="plain">
                      <app-role-marks [admin]="a.isAdmin" [curatorOf]="a.curatorOf" none="No role" />
                    </td>
                    <td role="cell" data-label="Logins">
                      <span>{{ logins(a) }}</span>
                    </td>
                    <td role="cell" data-label="Entries" class="num">
                      <span>{{ a.entries }}</span>
                    </td>
                    <td role="cell" data-label="Last sign in" class="nowrap">
                      <span>{{ a.lastLoginAt ? (a.lastLoginAt | date: 'd MMM y') : 'Never' }}</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-pager [total]="p.total" [skip]="p.skip" [limit]="p.limit" (skipChange)="go($event)" />
        } @else {
          <div class="empty"><p>No account matches.</p></div>
        }
      } @else {
        <app-loading label="Loading accounts" />
      }
    </div>
  `,
  styleUrl: './rows.scss',
  styles: `
    .open {
      margin-right: var(--space-2);
    }
    .under {
      display: block;
      color: var(--dome-muted);
      overflow-wrap: anywhere;
    }
  `,
})
export class Accounts {
  private readonly api = inject(AdminApi);
  private readonly accountApi = inject(AccountApi);
  private readonly router = inject(Router);
  readonly q = input('');
  readonly role = input('');
  readonly provider = input('');
  readonly suspended = input('');
  readonly sort = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });

  protected readonly val = val;
  protected readonly plural = plural;

  protected readonly accounts = rxResource({
    params: () => ({
      q: this.q(),
      role: this.role(),
      provider: this.provider(),
      suspended: this.suspended(),
      sort: this.sort(),
      skip: this.skip(),
      limit: 25,
    }),
    stream: ({ params }) => this.api.accounts(params),
  });
  protected readonly page = linkedSignal<Page<AdminAccount> | undefined, Page<AdminAccount> | undefined>({
    source: () => (this.accounts.hasValue() ? this.accounts.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  private readonly providers = rxResource({ stream: () => this.accountApi.providers() });
  protected readonly providerChoices = computed(() => (this.providers.hasValue() ? this.providers.value() : []));
  protected readonly filtered = computed(
    () => !!(this.q() || this.role() || this.provider() || this.suspended()),
  );

  protected logins(account: AdminAccount): string {
    const label = (id: string) => this.providerChoices().find((p) => p.id === id)?.label ?? id;
    return account.providers.map(label).join(', ') || 'None';
  }

  protected set(changes: Record<string, string | null>): void {
    const clean = Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, value || null]));
    void this.router.navigate([], { queryParams: { skip: null, ...clean }, queryParamsHandling: 'merge' });
  }

  protected go(skip: number): void {
    void this.router.navigate([], { queryParams: { skip: skip || null }, queryParamsHandling: 'merge' });
  }

  protected clear(): void {
    void this.router.navigate([], { queryParams: { sort: this.sort() || null } });
  }

  protected search(event: Event, q: string): void {
    event.preventDefault();
    this.set({ q: q.trim() });
  }
}
