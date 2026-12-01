import { DatePipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { AccountApi } from '../../core/api/account.api';
import { CopyButton } from '../../shared/copy-button';

export interface SignInId {
  provider: string;
  issuer: string;
  subject: string;
  linkedAt: string;
  /** Sent to admins only. False when the Registry ignores this login. */
  valid?: boolean;
}

/** The issuer and subject of each login, and the value that names it in the server settings. */
@Component({
  selector: 'app-sign-in-ids',
  imports: [CopyButton, DatePipe],
  template: `
    <ul class="plain-list">
      @for (id of logins(); track id.issuer + id.subject) {
        <li [class.is-bad]="id.valid === false">
          <p class="name">
            <strong>{{ label(id.provider) }}</strong>
            @if (id.linkedAt) {
              <span class="muted small">Linked on {{ id.linkedAt | date: 'd MMM y' }}</span>
            }
          </p>
          <dl class="facts">
            <dt>Issuer</dt>
            <dd>{{ id.issuer }}</dd>
            <dt>Subject</dt>
            <dd>{{ id.subject }}</dd>
          </dl>
          @if (id.valid === false) {
            <p class="warning">
              <i class="icon icon-common icon-exclamation-triangle" aria-hidden="true"></i>
              The Registry did not add this login and ignores it, so tell the maintainer.
            </p>
          } @else {
            <p class="value">
              <code>{{ id.issuer }}|{{ id.subject }}</code>
              <app-copy-button [text]="id.issuer + '|' + id.subject" [what]="'the sign-in id of ' + label(id.provider)" />
            </p>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      display: grid;
      gap: var(--space-4);
      max-width: none;
    }
    li {
      margin: 0;
      padding: var(--space-4);
      border: 1px solid var(--dome-border);
      border-left: 4px solid var(--dome-navy);
      border-radius: var(--radius-control);
      background: var(--dome-surface-alt);
    }
    li.is-bad {
      border-left-color: var(--dome-danger);
      background: var(--dome-danger-tint);
    }
    p {
      margin: 0;
    }
    .name {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 0 var(--space-3);
      margin-bottom: var(--space-2);
    }
    .name strong {
      color: var(--dome-navy);
    }
    dl {
      margin-bottom: var(--space-3);
      font-size: var(--text-sm);
    }
    dd,
    code {
      overflow-wrap: anywhere;
    }
    .value {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-3);
      padding: var(--space-2) var(--space-3);
      border: 1px solid var(--dome-border);
      border-radius: var(--radius-control);
      background: var(--dome-surface);
    }
    code {
      flex: 1 1 12rem;
      min-width: 0;
    }
    .warning {
      color: var(--dome-danger);
      font-weight: 700;
    }
  `,
})
export class SignInIds {
  private readonly api = inject(AccountApi);
  readonly logins = input.required<readonly SignInId[]>();
  private readonly providers = rxResource({ stream: () => this.api.providers() });
  private readonly labels = computed(() => new Map(this.providers.hasValue() ? this.providers.value().map((p) => [p.id, p.label]) : []));

  protected label(id: string): string {
    return this.labels().get(id) ?? id;
  }
}
