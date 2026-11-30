import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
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

@Component({
  selector: 'app-requests',
  imports: [DatePipe, Dialog, JournalPicker, LoadError, Loading, RouterLink],
  template: `
    <div class="work-head">
      <h1>Journal requests</h1>
      <p>Journals and conferences that authors asked for because they are not in the list.</p>
    </div>
    @if (requests.hasValue()) {
      @for (r of open(); track r.id) {
        <article class="request">
          <div>
            <h2>{{ r.name }}</h2>
            <p class="muted small">
              Asked by {{ r.requestedBy?.name ?? 'a registered user' }} on {{ r.at | date: 'd MMM y' }}.
              {{ r.issn ? 'ISSN ' + r.issn + '.' : 'No ISSN given.' }}
              @if (r.url) {
                <a [href]="r.url" rel="noopener nofollow">{{ r.url }}</a>.&ngsp;
              }
              @if (r.entryId) {
                For <a [routerLink]="['/reviewing', r.entryId]">entry {{ r.entryId }}</a>.
              }
            </p>
          </div>
          <div class="button-row">
            <button type="button" class="button button-small button-primary" (click)="start(r)">
              Match to a journal<span class="visually-hidden"> {{ r.name }}</span>
            </button>
            <button type="button" class="button button-small" (click)="decline(r)">
              Decline<span class="visually-hidden"> {{ r.name }}</span>
            </button>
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
  `,
  styles: `
    .request {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3) var(--space-5);
      padding: var(--space-4) 0;
      border-bottom: 1px solid var(--dome-border);
    }
    .request > :first-child {
      flex: 1 1 20rem;
    }
    h2 {
      margin: 0;
      font-size: var(--text-lg);
    }
    p {
      margin-bottom: 0;
    }
    form p {
      margin-bottom: var(--space-4);
    }
  `,
})
export class Requests {
  private readonly api = inject(AdminApi);
  private readonly announcer = inject(Announcer);
  private readonly dialog = viewChild.required(Dialog);
  protected readonly current = signal<JournalRequest | null>(null);
  protected readonly journal = signal<Journal | null>(null);
  protected readonly problem = signal('');

  protected readonly requests = rxResource({ stream: () => this.api.journalRequests() });
  protected readonly open = computed(() =>
    this.requests.hasValue() ? this.requests.value().filter((r) => r.state === 'open') : [],
  );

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
    await this.decide(request, 'accepted', journal.id);
  }

  protected async decline(request: JournalRequest): Promise<void> {
    this.current.set(null);
    await this.decide(request, 'declined');
  }

  private async decide(request: JournalRequest, state: 'accepted' | 'declined', journalId?: string): Promise<void> {
    this.problem.set('');
    try {
      await firstValueFrom(this.api.decideJournalRequest(request.id, state, journalId));
      this.dialog().close();
      this.current.set(null);
      this.requests.reload();
      this.announcer.say(state === 'accepted' ? 'Request accepted' : 'Request declined');
    } catch (error) {
      this.problem.set(errorMessage(error));
    }
  }
}
