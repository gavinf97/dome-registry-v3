import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, switchMap } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { errorMessage } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { AdminJournal, Grant } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { val } from '../../core/dom';
import { plural } from '../../core/dome/labels';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { ReasonDialog } from '../../shared/reason-dialog';
import { AccountPicker } from './account-picker';

/** One journal: its team, account by account, and where its alerts go. */
@Component({
  selector: 'app-admin-journal',
  imports: [AccountPicker, DatePipe, LoadError, Loading, PageBand, ReasonDialog, RouterLink],
  template: `
    @if (journal.hasValue()) {
      @let j = journal.value();
      <app-page-band icon="book" [heading]="j.name">
        <p above class="small up"><a routerLink="/admin/journals">Journals</a></p>
        <p class="team-state">
          @if (j.active) {
            <span class="state is-positive"><i class="icon icon-common icon-check-circle" aria-hidden="true"></i> Team started</span>&ngsp; Reviewed by the journal team
          } @else {
            <span class="state is-caution"><i class="icon icon-common icon-clock" aria-hidden="true"></i> No team</span>&ngsp; Reviewed by DOME admins
          }
        </p>
      </app-page-band>
      <div class="page">
        @if (!j.active && liveGrants()) {
          <div class="notice is-caution">
            <p>{{ plural(liveGrants(), 'person holds', 'people hold') }} a curator role here that works only once the team is started.</p>
          </div>
        }
        @if (message()) {
          <div class="notice is-positive" role="status"><p>{{ message() }}</p></div>
        }

        <div class="with-aside">
          <div>
            <section class="tint-card" aria-labelledby="team">
              <div class="tint-card-head">
                <h2 id="team" class="titled"><i class="icon icon-common icon-users" aria-hidden="true"></i>Curators</h2>
              </div>
              <div class="tint-card-body">
                @if (grants.hasValue()) {
                  @if (grants.value().length) {
                    <ul class="plain-list team">
                      @for (g of sortedGrants(); track g.id) {
                        <li>
                          <span>
                            <strong><a [routerLink]="['/admin/accounts', g.account.id]">{{ g.account.name }}</a></strong><br />
                            <span class="muted small">
                              Since {{ g.grantedAt | date: 'd MMM y' }},
                              @switch (g.state) {
                                @case ('live') {
                                  {{ g.endsAt ? 'ends on ' + (g.endsAt | date: 'd MMM y') : 'no end date' }}
                                }
                                @case ('ended') { ended on {{ g.endsAt | date: 'd MMM y' }} }
                                @case ('revoked') { removed{{ g.revokedAt ? ' on ' + (g.revokedAt | date: 'd MMM y') : '' }} }
                                @default { but the grant fails its check and gives no access, so tell the maintainer }
                              }
                            </span>
                          </span>
                          @if (g.state === 'live') {
                            <button type="button" class="button button-small button-danger" (click)="remove(g)">
                              Remove<span class="visually-hidden"> {{ g.account.name }}</span>
                            </button>
                          }
                        </li>
                      }
                    </ul>
                  } @else {
                    <div class="empty"><p>This journal has no curators yet.</p></div>
                  }
                } @else if (grants.error()) {
                  <app-load-error [error]="grants.error()" (retry)="grants.reload()" />
                } @else {
                  <app-loading label="Loading the team" [count]="1" />
                }
              </div>
            </section>

            <section class="tint-card add" aria-labelledby="add-heading">
              <div class="tint-card-head">
                <h2 id="add-heading" class="titled is-orange"><i class="icon icon-common icon-plus" aria-hidden="true"></i>Add a curator</h2>
              </div>
              <div class="tint-card-body">
                <p class="measure">
                  The person can see and decide on entries of this journal only.
                </p>
                <form class="measure" (submit)="add($event)">
                  <div class="field">
                    <label for="curator">Person</label>
                    <p class="field-help" id="curator-help">Type part of the name of someone who has signed in before</p>
                    <app-account-picker inputId="curator" describedBy="curator-help" (picked)="person.set($event)" />
                  </div>
                  <div class="field">
                    <label for="ends">Last day (optional)</label>
                    <input id="ends" type="date" class="input input-narrow" [min]="today" [value]="endsAt()" (input)="endsAt.set(val($event))" />
                  </div>
                  @if (problem()) {
                    <p class="field-error" role="alert">{{ problem() }}</p>
                  }
                  <button type="submit" class="button button-primary">Add curator</button>
                </form>
              </div>
            </section>
          </div>

          <aside aria-label="Journal settings">
            <div class="aside-block">
              <h2 class="titled"><i class="icon icon-common icon-file-signature" aria-hidden="true"></i>Team</h2>
              <button type="button" class="button button-small" (click)="setActive(j, !j.active)">
                {{ j.active ? 'Stop the team' : 'Start the team' }}
              </button>
            </div>
            <div class="aside-block">
              <form (submit)="saveMailbox($event)">
                <h2 class="titled"><i class="icon icon-common icon-envelope" aria-hidden="true"></i><label for="mailbox">Shared alert mailbox</label></h2>
                <p class="field-help" id="mailbox-help">Gets a copy of this journal's alerts, but is not a login</p>
                <input id="mailbox" type="email" class="input" aria-describedby="mailbox-help" [value]="mailbox()" (input)="mailbox.set(val($event))" />
                <p class="after"><button type="submit" class="button button-small">Save mailbox</button></p>
              </form>
            </div>
            <div class="aside-block">
              <h2 class="titled"><i class="icon icon-common icon-info" aria-hidden="true"></i>Details</h2>
              <dl class="facts">
                <dt>ISSN</dt>
                <dd>{{ j.issns.join(', ') || 'None' }}</dd>
                <dt>Id</dt>
                <dd>{{ j.id }}</dd>
                <dt>Kind</dt>
                <dd>{{ j.kind }}</dd>
                <dt>Entries</dt>
                <dd>{{ j.entries }}</dd>
              </dl>
              <p class="after"><a [routerLink]="['/journals', j.id]">Public page</a></p>
            </div>
          </aside>
        </div>
      </div>
    } @else {
      <div class="page">
        @if (journal.error()) {
          <h1>Journal</h1>
          <app-load-error [error]="journal.error()" (retry)="journal.reload()" />
        } @else {
          <h1 class="visually-hidden">Journal</h1>
          <app-loading label="Loading the journal" />
        }
      </div>
    }
    <app-reason-dialog />
  `,
  styles: `
    .up {
      margin-bottom: var(--space-1);
    }
    .up a {
      color: var(--dome-pale);
    }
    .team-state {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-3);
      margin: var(--space-2) 0 0;
    }
    .team-state .state {
      border-color: var(--dome-surface);
      background: var(--dome-surface);
    }
    .team li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-4);
      padding: var(--space-3) 0;
      border-bottom: 1px solid var(--dome-border);
    }
    .team li:first-child {
      padding-top: 0;
    }
    .team li:last-child {
      padding-bottom: 0;
      border-bottom: 0;
    }
    .add {
      margin-top: var(--space-5);
    }
    .after {
      margin: var(--space-3) 0 0;
    }
  `,
})
export class AdminJournalPage {
  private readonly api = inject(AdminApi);
  private readonly entries = inject(EntriesApi);
  private readonly announcer = inject(Announcer);
  private readonly dialog = viewChild.required(ReasonDialog);
  readonly id = input.required<string>();

  protected readonly val = val;
  protected readonly plural = plural;
  protected readonly today = new Date().toISOString().slice(0, 10);
  protected readonly person = signal<{ id: string; name: string } | null>(null);
  protected readonly endsAt = signal('');
  protected readonly problem = signal('');
  protected readonly message = signal('');

  protected readonly journal = rxResource<AdminJournal, string>({
    params: () => this.id(),
    // The outline has no admin route for one journal, so the mailbox comes from the admin list.
    stream: ({ params }) =>
      this.entries.journal(params).pipe(
        switchMap((journal) =>
          this.api.journals({ q: journal.name, limit: 100 }).pipe(
            map((list) => ({ ...journal, ...list.find((j) => j.id === journal.id) })),
            catchError(() => of<AdminJournal>(journal)),
          ),
        ),
      ),
  });
  protected readonly grants = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.grants(params),
  });
  /** Live grants first, then the past ones. */
  protected readonly sortedGrants = computed(() =>
    this.grants.hasValue()
      ? [...this.grants.value()].sort(
          (a, b) => Number(b.state === 'live') - Number(a.state === 'live') || b.grantedAt.localeCompare(a.grantedAt),
        )
      : [],
  );
  protected readonly liveGrants = computed(() => this.sortedGrants().filter((g) => g.state === 'live').length);
  private readonly name = computed(() => (this.journal.hasValue() ? this.journal.value().name : ''));
  protected readonly mailbox = linkedSignal(() =>
    this.journal.hasValue() ? (this.journal.value().alertMailbox ?? '') : '',
  );

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    this.problem.set('');
    const person = this.person();
    if (!person) {
      this.problem.set('Choose a person from the list.');
      return;
    }
    try {
      // The last day counts in full, so access ends when that day does.
      const ends = this.endsAt() ? new Date(`${this.endsAt()}T23:59:59`).toISOString() : undefined;
      await firstValueFrom(this.api.addGrant(this.id(), person.id, ends));
      this.message.set(`${person.name} can now review entries of ${this.name()}.`);
      this.endsAt.set('');
      this.grants.reload();
    } catch (error) {
      this.problem.set(errorMessage(error));
    }
  }

  protected remove(grant: Grant): void {
    this.dialog().ask({
      heading: `Remove ${grant.account.name}`,
      explain: `They lose access to entries of ${this.name()} at once. What they did before stays in the history.`,
      reasonLabel: 'Reason',
      confirm: 'Remove curator',
      danger: true,
      run: async (reason) => {
        await firstValueFrom(this.api.removeGrant(grant.id, reason));
        this.grants.reload();
        this.message.set(`${grant.account.name} was removed.`);
      },
    });
  }

  protected setActive(journal: AdminJournal, active: boolean): void {
    this.dialog().ask({
      heading: active ? 'Start the journal team' : 'Stop the journal team',
      explain: active
        ? 'New submissions for this journal go to its curators.'
        : 'New submissions for this journal go to DOME admins. The curators keep their grants.',
      confirm: active ? 'Start the team' : 'Stop the team',
      run: async () => {
        await firstValueFrom(this.api.updateJournal(journal.id, { active }));
        this.journal.reload();
        this.message.set(active ? 'The journal team is active.' : 'The journal team is not active.');
      },
    });
  }

  protected async saveMailbox(event: Event): Promise<void> {
    event.preventDefault();
    try {
      await firstValueFrom(this.api.updateJournal(this.id(), { alertMailbox: this.mailbox().trim() || null }));
      this.message.set('The mailbox is saved.');
      this.announcer.say('The mailbox is saved');
    } catch (error) {
      this.message.set(errorMessage(error));
    }
  }
}
