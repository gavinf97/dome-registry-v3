import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { errorMessage } from '../../core/api/api-error';
import { Journal, JournalRequest } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { Dialog } from '../../shared/dialog';
import { JournalPicker } from '../../shared/journal-picker';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { AdminDesk } from './desk';

@Component({
  selector: 'app-requests',
  imports: [DatePipe, Dialog, JournalPicker, LoadError, Loading, PageBand, RouterLink],
  template: `
    <app-page-band icon="bell" heading="Journal requests" text="Journals and conferences that authors have asked for" />
    <div class="page">
      @if (requests.hasValue()) {
        @for (r of open(); track r.id) {
          <article class="tint-card request">
            <div class="tint-card-head">
              <h2 class="titled"><i class="icon icon-common icon-book" aria-hidden="true"></i>{{ r.name }}</h2>
            </div>
            <div class="tint-card-body">
              <p>
                Asked by <a [routerLink]="['/admin/accounts', r.requestedBy.id]">{{ r.requestedBy.name }}</a> on {{ r.createdAt | date: 'd MMM y' }}.
                {{ r.issn ? 'ISSN ' + r.issn + '.' : 'No ISSN given.' }}
                @if (r.url) {
                  <a [href]="r.url" rel="noopener nofollow">{{ r.url }}</a>.&ngsp;
                }
                @if (r.entryId) {
                  For <a [routerLink]="['/reviewing', r.entryId]">entry {{ r.entryId }}</a>.
                }
              </p>
              <div class="button-row">
                <button type="button" class="button button-small button-primary" (click)="start(r)">
                  Match to a journal<span class="visually-hidden"> {{ r.name }}</span>
                </button>
                <button type="button" class="button button-small" (click)="decline(r)">
                  Decline<span class="visually-hidden"> {{ r.name }}</span>
                </button>
              </div>
            </div>
          </article>
        } @empty {
          <div class="empty"><p>No open requests.</p></div>
        }
        @if (problem() && !current()) {
          <p class="field-error" role="alert">{{ problem() }}</p>
        }
      } @else if (requests.error()) {
        <app-load-error [error]="requests.error()" (retry)="requests.reload()" />
      } @else {
        <app-loading label="Loading requests" />
      }

      <app-dialog [heading]="'Match ' + (current()?.name ?? '')">
        <form (submit)="accept($event)">
          <p>
            Choose the journal that this request means. If it is not in the list,
            <a routerLink="/admin/journals">add it first</a>.
          </p>
          <div class="field">
            <label for="match">Journal</label>
            <app-journal-picker inputId="match" (picked)="journal.set($event)" />
          </div>
          @if (problem()) {
            <p class="field-error" role="alert">{{ problem() }}</p>
          }
          <button type="submit" class="button button-primary">Accept request</button>
        </form>
      </app-dialog>
    </div>
  `,
  styles: `
    .request {
      margin-bottom: var(--space-4);
    }
    .tint-card-body {
      overflow-wrap: anywhere;
    }
  `,
})
export class Requests {
  private readonly api = inject(AdminApi);
  private readonly desk = inject(AdminDesk);
  private readonly announcer = inject(Announcer);
  private readonly dialog = viewChild.required(Dialog);
  protected readonly current = signal<JournalRequest | null>(null);
  protected readonly journal = signal<Journal | null>(null);
  protected readonly problem = signal('');

  protected readonly requests = rxResource({ stream: () => this.api.journalRequests() });
  protected readonly open = computed(() =>
    this.requests.hasValue() ? this.requests.value().filter((r) => r.state === 'open') : [],
  );

  constructor() {
    effect(() => {
      if (this.requests.hasValue()) this.desk.openRequests.set(this.open().length);
    });
  }

  protected start(request: JournalRequest): void {
    this.current.set(request);
    this.journal.set(null);
    this.problem.set('');
    this.dialog().open();
  }

  protected async accept(event: Event): Promise<void> {
    event.preventDefault();
    const journal = this.journal();
    const request = this.current();
    if (!journal || !request) {
      this.problem.set('Choose a journal from the list.');
      return;
    }
    await this.decide(request, 'added', journal.id);
  }

  protected async decline(request: JournalRequest): Promise<void> {
    this.current.set(null);
    await this.decide(request, 'declined');
  }

  private async decide(request: JournalRequest, state: 'added' | 'declined', journalId?: string): Promise<void> {
    this.problem.set('');
    try {
      await firstValueFrom(this.api.decideJournalRequest(request.id, state, journalId));
      this.dialog().close();
      this.current.set(null);
      this.requests.reload();
      this.announcer.say(state === 'added' ? 'Request accepted' : 'Request declined');
    } catch (error) {
      this.problem.set(errorMessage(error));
    }
  }
}
