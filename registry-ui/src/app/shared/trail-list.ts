import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { TrailEvent } from '../core/api/types';
import { pathLabel } from '../core/dome/fields';
import { actionLabel, detailLine, roleLabel } from '../core/dome/labels';

/** The provenance trail, newest first. */
@Component({
  selector: 'app-trail-list',
  imports: [DatePipe],
  template: `
    <ol class="trail">
      @for (event of newest(); track event.seq) {
        <li>
          <p class="what">
            <strong>{{ action(event.action) }}</strong>
            @if (event.version) {
              <span>, version {{ event.version }}</span>
            }
          </p>
          <p class="who">
            <time [attr.datetime]="event.at">{{ event.at | date: 'd MMM y, HH:mm' }}</time>
            by {{ event.actor?.name ?? 'the Registry' }}@if (event.role) {, {{ role(event.role) }}}
          </p>
          @if (event.reason) {
            <p class="more">Reason: {{ event.reason }}</p>
          }
          @if (detail(event.detail); as text) {
            <p class="more">Details: {{ text }}</p>
          }
          @if (event.changedFields.length) {
            <p class="more">Fields: {{ fields(event) }}</p>
          }
          @if (event.scoreBefore !== undefined && event.scoreAfter !== undefined && event.scoreBefore !== event.scoreAfter) {
            <p class="more">Fields reported: {{ event.scoreBefore }} before, {{ event.scoreAfter }} after</p>
          }
        </li>
      }
    </ol>
  `,
  styles: `
    .trail {
      margin: 0;
      padding: 0 0 0 var(--space-4);
      border-left: 2px solid var(--dome-border);
      list-style: none;
    }
    li {
      position: relative;
      margin-bottom: var(--space-4);
    }
    li::before {
      content: '';
      position: absolute;
      left: calc(-1 * var(--space-4) - 6px);
      top: 0.55em;
      width: 10px;
      height: 10px;
      border: 2px solid var(--dome-navy);
      border-radius: 50%;
      background: var(--dome-surface);
    }
    li:first-child::before {
      border-color: var(--dome-orange);
      background: var(--dome-orange);
    }
    p {
      margin: 0;
    }
    .what strong {
      color: var(--dome-navy);
    }
    .who,
    .more {
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }
  `,
})
export class TrailList {
  readonly events = input.required<readonly TrailEvent[]>();
  protected readonly newest = computed(() => [...this.events()].sort((a, b) => b.seq - a.seq));
  protected readonly action = actionLabel;
  protected readonly detail = detailLine;
  protected readonly role = roleLabel;

  protected fields(event: TrailEvent): string {
    return event.changedFields.map(pathLabel).join(', ');
  }
}
