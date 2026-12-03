import { Component, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { QueueItem } from '../../core/api/types';
import { flagLabel, plural, stateLabel } from '../../core/dome/labels';
import { checked } from '../../core/dom';
import { StateTag } from '../../shared/state-tag';

/** Work waiting for a reviewer. Tick boxes appear when the page asks for them. */
@Component({
  selector: 'app-queue-list',
  imports: [RouterLink, StateTag],
  template: `
    <ul class="plain-list">
      @for (item of items(); track item.id) {
        <li class="row" [class]="tone(item)" [class.can-pick]="pick()">
          @if (pick()) {
            <input
              type="checkbox"
              [id]="'pick-' + item.id"
              [attr.aria-label]="'Choose ' + (item.title || item.id)"
              [checked]="chosen().has(item.id)"
              (change)="toggle(item.id, checked($event))"
            />
          }
          <div>
            <p class="line">
              <app-state-tag [state]="item.status" />
              @if (item.removalRequested) {
                <span class="state is-danger"><i class="icon icon-common icon-flag" aria-hidden="true"></i> Removal requested</span>
              }
              @if (item.flag; as f) {
                <span class="state is-danger"><i class="icon icon-common icon-flag" aria-hidden="true"></i> {{ flagLabel(f.kind) }}</span>
              }
              @if (item.possibleDuplicate) {
                <span class="state is-caution"><i class="icon icon-common icon-copy" aria-hidden="true"></i> Possible duplicate</span>
              }
              @if (item.status === 'submitted') {
                <span class="small"><strong>{{ waiting(item) }}</strong></span>
              }
            </p>
            <h2><a [routerLink]="['/reviewing', item.id]">{{ item.title || 'Untitled entry' }}</a></h2>
            @if (item.removalRequested; as request) {
              <p class="small request">Reason given: {{ request.reason }}</p>
            }
            @if (item.possibleDuplicate) {
              <p class="small duplicate">
                {{ item.submitterIsAuthor ? 'The paper already had an entry, and the sender says they are an author' : 'The paper already had an entry, and the sender did not say they are an author' }}
              </p>
            }
            <p class="muted small">
              {{ item.journalRef?.name || item.journal || 'No journal' }}{{ item.year ? ', ' + item.year : '' }}. {{ item.submitter ? (item.status === 'draft' ? 'By ' : 'Sent by ') + item.submitter.name + '.' : 'No owner.' }}
            </p>
          </div>
          <dl>
            <div><dt>Reported</dt><dd>{{ item.score.total }} of {{ item.score.max }}</dd></div>
            <div><dt>Drafted answers</dt><dd>{{ item.aiAnswers || 'None' }}</dd></div>
            <div>
              <dt>Same paper as</dt>
              <dd>
                @for (d of item.duplicateOf; track d.id; let last = $last) {
                  <a [routerLink]="['/review', d.id]" [attr.aria-label]="'Entry ' + d.id">{{ d.id }}</a>{{ last ? '' : ',' }}&ngsp;
                } @empty {
                  No other entry
                }
              </dd>
            </div>
            <div><dt>Reviewer</dt><dd>{{ item.assignedTo?.name ?? 'Not assigned' }}</dd></div>
          </dl>
        </li>
      }
    </ul>
  `,
  styles: `
    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-3) var(--space-5);
      margin-bottom: var(--space-3);
      padding: var(--space-4) var(--space-5);
      border: 1px solid var(--dome-border);
      border-left: 6px solid var(--dome-muted);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
    }
    .row.is-caution {
      border-left-color: var(--dome-caution);
    }
    .row.is-positive {
      border-left-color: var(--dome-positive);
    }
    .row.is-danger {
      border-left-color: var(--dome-danger);
    }
    .request {
      margin-bottom: var(--space-1);
      padding-left: var(--space-3);
      border-left: 3px solid var(--dome-danger);
    }
    .duplicate {
      margin-bottom: var(--space-1);
      padding-left: var(--space-3);
      border-left: 3px solid var(--dome-caution);
    }
    .row.can-pick {
      grid-template-columns: 24px minmax(0, 1fr);
    }
    .can-pick dl {
      grid-column: 2;
    }
    input {
      width: 20px;
      height: 20px;
      margin-top: 4px;
      accent-color: var(--dome-navy);
    }
    @media (min-width: 992px) {
      .row {
        grid-template-columns: minmax(0, 1fr) 19rem;
      }
      .row.can-pick {
        grid-template-columns: 24px minmax(0, 1fr) 19rem;
      }
      .can-pick dl {
        grid-column: 3;
      }
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-3);
      margin-bottom: var(--space-1);
    }
    h2 {
      margin-bottom: var(--space-1);
      font-size: var(--text-lg);
    }
    h2 a {
      text-decoration: none;
    }
    h2 a:hover {
      text-decoration: underline;
    }
    p {
      margin: 0;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(6rem, 1fr));
      gap: var(--space-1) var(--space-4);
      margin: 0;
      font-size: var(--text-sm);
    }
    dt {
      color: var(--dome-muted);
      font-weight: 400;
    }
    dd {
      margin: 0;
    }
  `,
})
export class QueueList {
  readonly items = input.required<readonly QueueItem[]>();
  readonly pick = input(false);
  readonly chosen = model<ReadonlySet<string>>(new Set());
  protected readonly plural = plural;
  protected readonly checked = checked;
  protected readonly flagLabel = flagLabel;

  protected tone(item: QueueItem): string {
    return stateLabel(item.status).tone;
  }

  protected waiting(item: QueueItem): string {
    return item.waitingDays < 1 ? 'Arrived today' : `Waiting ${plural(item.waitingDays, 'day')}`;
  }

  protected toggle(id: string, on: boolean): void {
    const next = new Set(this.chosen());
    if (on) next.add(id);
    else next.delete(id);
    this.chosen.set(next);
  }
}
