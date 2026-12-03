import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { ClaimRequest } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { ReasonDialog, ReasonRequest } from '../../shared/reason-dialog';
import { AdminDesk } from './desk';

/** Requests to take over an entry, with hints for the admin who decides. Decision 0009. */
@Component({
  selector: 'app-claim-requests',
  imports: [DatePipe, LoadError, Loading, PageBand, ReasonDialog, RouterLink],
  template: `
    <app-page-band icon="user" heading="Claim requests" text="People who asked to take over an entry that they could not claim themselves" />
    <div class="page">
      @if (requests.hasValue()) {
        @for (r of open(); track r.id) {
          <article class="tint-card request" [attr.aria-labelledby]="'claim-' + r.id">
            <div class="tint-card-head">
              <h2 class="titled" [id]="'claim-' + r.id">
                <i class="icon icon-common icon-user" aria-hidden="true"></i>
                @if (r.entry; as e) {
                  <a [routerLink]="['/review', e.id]">{{ e.title || 'Untitled entry' }}</a>
                } @else {
                  An entry that no longer exists
                }
              </h2>
            </div>
            <div class="tint-card-body">
              <dl class="facts">
                <div>
                  <dt>Asked by</dt>
                  <dd><a [routerLink]="['/admin/accounts', r.requester.id]">{{ r.requester.name }}</a> on {{ r.createdAt | date: 'd MMM y' }}</dd>
                </div>
                <div>
                  <dt>Their ORCID iD</dt>
                  <dd>
                    @if (r.requester.orcid; as orcid) {
                      <a [href]="'https://orcid.org/' + orcid" rel="noopener noreferrer">{{ orcid }}</a>
                    } @else {
                      No verified ORCID iD
                    }
                  </dd>
                </div>
                <div>
                  <dt>Authors of the paper</dt>
                  <dd>{{ r.entry?.authors || 'Not given' }}</dd>
                </div>
                <div>
                  <dt>Owner now</dt>
                  <dd>
                    @if (r.entry?.owner; as owner) {
                      <a [routerLink]="['/admin/accounts', owner.id]">{{ owner.name }}</a>
                    } @else {
                      No owner
                    }
                  </dd>
                </div>
                <div>
                  <dt>Their message</dt>
                  <dd class="message">{{ r.message || 'No message' }}</dd>
                </div>
              </dl>
              <h3 class="hints-heading">Matches to check</h3>
              <ul class="hints">
                <li [class.is-match]="r.hints.nameInAuthors">{{ r.hints.nameInAuthors ? 'Their surname is in the author list' : 'Their surname is not in the author list' }}</li>
                <li [class.is-match]="r.hints.orcidInAuthors">{{ r.hints.orcidInAuthors ? "Their ORCID iD is one of the paper's author iDs" : "Their ORCID iD is not one of the paper's author iDs" }}</li>
                @if (r.hints.orcidIsV1Owner) {
                  <li class="is-match">Their ORCID iD is the one the first Registry recorded for this entry</li>
                }
              </ul>
              <div class="button-row">
                <button type="button" class="button button-small button-primary" [disabled]="!r.entry" (click)="approve(r)">
                  Give them the entry<span class="visually-hidden"> {{ r.entry?.title }}</span>
                </button>
                <button type="button" class="button button-small" (click)="decline(r)">
                  Decline<span class="visually-hidden"> the request by {{ r.requester.name }}</span>
                </button>
              </div>
            </div>
          </article>
        } @empty {
          <div class="empty"><p>No open requests.</p></div>
        }

        @if (answered().length) {
          <h2 class="answered-heading">Answered</h2>
          <ul class="plain-list answered">
            @for (r of answered(); track r.id) {
              <li>
                <strong>{{ r.state === 'approved' ? 'Given' : 'Declined' }}</strong>
                {{ r.decidedAt | date: 'd MMM y' }}:
                {{ r.requester.name }} for
                @if (r.entry; as e) {
                  <a [routerLink]="['/review', e.id]">{{ e.title || e.id }}</a>
                } @else {
                  an entry that no longer exists
                }
                @if (r.reason) {
                  <span class="muted">, with the reason "{{ r.reason }}"</span>
                }
              </li>
            }
          </ul>
        }
      } @else if (requests.error()) {
        <app-load-error [error]="requests.error()" (retry)="requests.reload()" />
      } @else {
        <app-loading label="Loading requests" />
      }
      <app-reason-dialog />
    </div>
  `,
  styles: `
    .request {
      margin-bottom: var(--space-4);
    }
    .tint-card-body {
      overflow-wrap: anywhere;
    }
    .facts {
      display: grid;
      gap: var(--space-2) var(--space-5);
      margin-bottom: var(--space-4);
    }
    @media (min-width: 768px) {
      .facts {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    dt {
      color: var(--dome-muted);
      font-size: var(--text-sm);
      font-weight: 400;
    }
    dd {
      margin: 0;
    }
    .message {
      white-space: pre-line;
    }
    .hints-heading {
      font-size: var(--text-md);
    }
    .hints {
      margin-bottom: var(--space-4);
      padding-left: var(--space-4);
    }
    .hints .is-match {
      font-weight: 700;
    }
    .answered-heading {
      margin-top: var(--space-6);
      font-size: var(--text-lg);
    }
    .answered li + li {
      margin-top: var(--space-2);
    }
  `,
})
export class ClaimRequests {
  private readonly api = inject(AdminApi);
  private readonly desk = inject(AdminDesk);
  private readonly announcer = inject(Announcer);
  private readonly dialog = viewChild.required(ReasonDialog);

  protected readonly requests = rxResource({ stream: () => this.api.claimRequests('all') });
  protected readonly open = computed(() =>
    this.requests.hasValue() ? this.requests.value().filter((r) => r.state === 'open') : [],
  );
  protected readonly answered = computed(() =>
    this.requests.hasValue() ? this.requests.value().filter((r) => r.state !== 'open').slice(0, 20) : [],
  );

  constructor() {
    effect(() => {
      if (this.requests.hasValue()) this.desk.openClaims.set(this.open().length);
    });
  }

  protected approve(r: ClaimRequest): void {
    this.ask(r, 'approved', {
      heading: 'Give them the entry',
      explain: `${r.requester.name} becomes the owner of this entry, and the entry's history records the change.`,
      reasonLabel: 'Note for the history',
      reasonOptional: true,
      confirm: 'Give them the entry',
    });
  }

  protected decline(r: ClaimRequest): void {
    this.ask(r, 'declined', {
      heading: 'Decline this request',
      explain: 'The entry stays with its owner, and the person sees your reason on their account page.',
      reasonLabel: 'Reason',
      reasonHelp: 'The person sees this',
      confirm: 'Decline',
      danger: true,
    });
  }

  private ask(r: ClaimRequest, state: 'approved' | 'declined', request: Omit<ReasonRequest, 'run'>): void {
    this.dialog().ask({
      ...request,
      run: async (reason) => {
        await firstValueFrom(this.api.decideClaimRequest(r.id, state, reason));
        this.requests.reload();
        this.announcer.say(state === 'approved' ? 'Entry given' : 'Request declined');
      },
    });
  }
}
