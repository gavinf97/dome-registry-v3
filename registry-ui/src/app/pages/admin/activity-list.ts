import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminEvent } from '../../core/api/admin.api';
import { actionLabel, roleLabel } from '../../core/dome/labels';

export interface StreamLink {
  text: string;
  link?: string[];
}

/** Where the history of an event can be opened. A stream without a page keeps its name. */
export function streamLink(event: { stream: string; entry?: string }): StreamLink {
  if (event.entry) return { text: `Entry ${event.entry}`, link: ['/reviewing', event.entry] };
  const [kind, id] = event.stream.split(':');
  if (id && kind === 'account') return { text: 'Account', link: ['/admin/accounts', id] };
  if (id && kind === 'journal') return { text: 'Journal', link: ['/admin/journals', id] };
  return { text: event.stream };
}

const ICONS: Record<string, string> = {
  published: 'check-circle',
  submitted: 'paper-plane',
  returned: 'comments',
  rejected: 'times-circle',
  flagged: 'flag',
  removed: 'trash',
  'removal-requested': 'exclamation-triangle',
  locked: 'lock',
  imported: 'download',
};

/** The latest events, newest first, each with a way to what it is about. */
@Component({
  selector: 'app-activity-list',
  imports: [DatePipe, RouterLink],
  template: `
    <ol>
      @for (event of events(); track event.stream + event.seq) {
        @let about = to(event);
        <li>
          <i class="icon icon-common" [class]="'icon-' + icon(event.action)" aria-hidden="true"></i>
          <div>
            <p>
              <strong>{{ action(event.action) }}</strong>
              @if (about.link; as link) {
                <a [routerLink]="link">{{ about.text }}<span class="visually-hidden">, {{ action(event.action) }}</span></a>
              } @else {
                <code>{{ about.text }}</code>
              }
            </p>
            <p class="muted small">
              <time [attr.datetime]="event.at">{{ event.at | date: 'd MMM y, HH:mm' }}</time>
              @if (people()) {
                by
                @if (event.actor; as actor) {
                  <a [routerLink]="['/admin/accounts', actor.id]">{{ actor.name }}</a>
                } @else {
                  the Registry
                }
              }
              @if (event.role) {
                <span>as {{ role(event.role) }}</span>
              }
            </p>
            @if (event.reason) {
              <p class="small">Reason: {{ event.reason }}</p>
            }
          </div>
        </li>
      }
    </ol>
  `,
  styles: `
    ol {
      max-width: none;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: 32px minmax(0, 1fr);
      gap: var(--space-3);
      margin: 0;
      padding: var(--space-3) 0;
      border-bottom: 1px solid var(--dome-border);
    }
    li:first-child {
      padding-top: 0;
    }
    li:last-child {
      padding-bottom: 0;
      border-bottom: 0;
    }
    .icon {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--dome-pale-tint);
      color: var(--icon-on-light, var(--dome-navy));
      line-height: 1;
    }
    p {
      display: flex;
      flex-wrap: wrap;
      gap: 0 var(--space-2);
      margin: 0;
    }
    strong {
      color: var(--dome-navy);
    }
  `,
})
export class ActivityList {
  readonly events = input.required<readonly AdminEvent[]>();
  /** Off on the page of one person, where every event is theirs. */
  readonly people = input(true);
  protected readonly action = actionLabel;
  protected readonly role = roleLabel;
  protected readonly to = streamLink;

  protected icon(action: string): string {
    return (
      ICONS[action] ??
      (action.startsWith('account') ? 'user'
      : action.startsWith('grant') ? 'users'
      : action.startsWith('journal') ? 'book'
      : 'history')
    );
  }
}
