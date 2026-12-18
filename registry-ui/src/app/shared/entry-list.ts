import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EntriesApi } from '../core/api/entries.api';
import { EntrySummary, FlagKind } from '../core/api/types';
import { flagLabel } from '../core/dome/labels';
import { plainLine } from '../core/dome/markdown';
import { CopilotMark } from './copilot-mark';
import { ScoreBar } from './score-bar';

/** Published entries as a list of cards. The whole card is one link. */
@Component({
  selector: 'app-entry-list',
  imports: [CopilotMark, DatePipe, RouterLink, ScoreBar],
  template: `
    <ul class="plain-list entries">
      @for (entry of entries(); track entry.id) {
        <li class="entry" (pointerenter)="soon(entry.id, $event)" (pointerleave)="cancel()" (focusin)="soon(entry.id)" (focusout)="cancel()">
          <div class="main">
            <h3><a [routerLink]="['/review', entry.id]">{{ plain(entry.title) }}</a></h3>
            <p class="authors">{{ plain(entry.authors) }}</p>
            <p class="meta">
              @if (entry.flag; as flag) {
                <span class="state flag" [class]="flagTone(flag.kind)"
                  ><i class="icon icon-common icon-flag" aria-hidden="true"></i> {{ flagLabel(flag.kind) }}</span
                >
              }
              <span>{{ entry.journalRef?.name ?? entry.journal }}</span>
              <span class="year">{{ entry.year }}</span>
              @if (entry.authorship === 'ai') {
                <span class="ai"><app-copilot-mark [size]="18" /> AI assisted</span>
              }
              @if (entry.matchedIn === 'answers') {
                <span class="found-in"><i class="icon icon-common icon-search" aria-hidden="true"></i> Found in the answers</span>
              }
              @if (showDate() && entry.publishedAt) {
                <span>Added <time [attr.datetime]="entry.publishedAt">{{ entry.publishedAt | date: 'd MMM y' }}</time></span>
              }
            </p>
          </div>
          <app-score-bar class="score" [score]="entry.score" />
        </li>
      }
    </ul>
  `,
  styles: `
    .entries {
      display: grid;
      gap: var(--space-3);
    }
    .entry {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-3);
      padding: var(--space-4) var(--space-5);
      border: 1px solid var(--dome-border);
      border-left: 4px solid var(--dome-orange);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
    }
    @media (min-width: 768px) {
      .entry {
        grid-template-columns: minmax(0, 1fr) 11rem;
        gap: var(--space-6);
        align-items: center;
      }
    }
    .entry:hover {
      border-color: var(--dome-navy);
      border-left-color: var(--dome-orange);
    }
    h3 {
      margin-bottom: var(--space-1);
      font-size: var(--text-lg);
    }
    h3 a {
      text-decoration: none;
    }
    h3 a::after {
      content: '';
      position: absolute;
      inset: 0;
    }
    .entry:hover h3 a {
      color: var(--dome-navy);
      text-decoration: underline;
    }
    p {
      margin: 0;
    }
    .authors {
      overflow: hidden;
      color: var(--dome-ink);
      font-size: var(--text-sm);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-4);
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }
    .ai {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      padding: 0 var(--space-2);
      border: 1px solid var(--dome-navy);
      border-radius: var(--radius-control);
      background: var(--dome-pale-tint);
      color: var(--dome-navy);
      font-weight: 700;
    }
  `,
})
export class EntryList {
  readonly entries = input.required<readonly EntrySummary[]>();
  readonly showDate = input(false);
  protected readonly plain = plainLine;
  protected readonly flagLabel = flagLabel;
  private readonly api = inject(EntriesApi);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  protected flagTone(kind: FlagKind): string {
    return kind === 'retracted' ? 'is-danger' : kind === 'concern' ? 'is-caution' : 'is-navy';
  }

  /** A pointer that rests on a card is likely to press it. A finger has already pressed. */
  protected soon(id: string, event?: PointerEvent): void {
    this.cancel();
    if (event && event.pointerType !== 'mouse') return;
    this.timer = setTimeout(() => this.api.prefetch(id), 120);
  }

  protected cancel(): void {
    clearTimeout(this.timer);
  }
}
