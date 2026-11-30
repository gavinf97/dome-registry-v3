import { DatePipe } from '@angular/common';
import { Component, inject, input, linkedSignal, numberAttribute, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { AdminAccount, Page } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Pager } from '../../shared/pager';
import { ReasonDialog } from '../../shared/reason-dialog';

@Component({
  selector: 'app-accounts',
  imports: [DatePipe, LoadError, Loading, Pager, ReasonDialog],
  template: `
    <div class="work-head">
      <h1>Accounts</h1>
      <p>Journal access is given on the page of each journal. Admins are set in the server's configuration.</p>
    </div>
    <form role="search" class="field measure" (submit)="search($event, text.value)">
      <label for="account-q">Name or ORCID iD</label>
      <div class="input-row">
        <input #text id="account-q" type="search" class="input" [value]="q() ?? ''" />
        <button type="submit" class="button">Search</button>
      </div>
    </form>
    @if (accounts.error()) {
      <app-load-error [error]="accounts.error()" (retry)="accounts.reload()" />
    } @else if (page(); as p) {
      @if (p.items.length) {
        <div class="table-wrap" tabindex="0" role="region" aria-label="Accounts">
          <table class="table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Journals</th>
                <th scope="col" class="num">Entries</th>
                <th scope="col">Last seen</th>
                <th scope="col">State</th>
                <th scope="col"><span class="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (a of p.items; track a.id) {
                <tr>
                  <th scope="row">
                    {{ a.name }}
                    @if (a.orcid) {
                      <br /><span class="muted small thin">{{ a.orcid }}</span>
                    }
                  </th>
                  <td>{{ journals(a) }}</td>
                  <td class="num">{{ a.entries ?? '' }}</td>
                  <td class="nowrap">{{ a.lastSeenAt ? (a.lastSeenAt | date: 'd MMM y') : '' }}</td>
                  <td>
                    @if (a.suspended) {
                      <span class="state is-danger">Suspended</span>
                    } @else if (a.isAdmin) {
                      <span class="state is-navy">Admin</span>
                    } @else {
                      Active
                    }
                  </td>
                  <td>
                    <button type="button" class="button button-small" (click)="suspend(a)">
                      {{ a.suspended ? 'Restore' : 'Suspend' }}<span class="visually-hidden"> {{ a.name }}</span>
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <app-pager [total]="p.total" [skip]="p.skip" [limit]="p.limit" (skipChange)="set({ skip: $event || null })" />
      } @else {
        <div class="empty"><p>No account matches.</p></div>
      }
    } @else {
      <app-loading label="Loading accounts" />
    }
    <app-reason-dialog />
  `,
  styles: `
    .thin {
      font-weight: 400;
    }
  `,
})
export class Accounts {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly dialog = viewChild.required(ReasonDialog);
  readonly q = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });

  protected readonly accounts = rxResource({
    params: () => ({ q: this.q(), skip: this.skip(), limit: 25 }),
    stream: ({ params }) => this.api.accounts(params),
  });
  protected readonly page = linkedSignal<Page<AdminAccount> | undefined, Page<AdminAccount> | undefined>({
    source: () => (this.accounts.hasValue() ? this.accounts.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });

  protected journals(account: AdminAccount): string {
    return account.curatorOf?.map((j) => j.name).join(', ') || 'None';
  }

  protected set(queryParams: Record<string, string | number | null>): void {
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge' });
  }

  protected search(event: Event, q: string): void {
    event.preventDefault();
    this.set({ q: q.trim() || null, skip: null });
  }

  protected suspend(account: AdminAccount): void {
    const on = !account.suspended;
    this.dialog().ask({
      heading: on ? `Suspend ${account.name}` : `Restore ${account.name}`,
      explain: on
        ? 'The person is signed out and cannot write or review. Their entries stay as they are.'
        : 'The person can sign in and write again. Journal access that was removed is not given back.',
      reasonLabel: 'Reason',
      confirm: on ? 'Suspend account' : 'Restore account',
      danger: on,
      run: async (reason) => {
        await firstValueFrom(this.api.suspend(account.id, on, reason));
        this.accounts.reload();
        this.announcer.say(on ? 'Account suspended' : 'Account restored');
      },
    });
  }
}
