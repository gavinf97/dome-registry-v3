import { Component, booleanAttribute, input } from '@angular/core';

/** A titled part of a page that opens on request. The browser finds and opens it in a search too. */
@Component({
  selector: 'app-fold',
  template: `
    <details [open]="startOpen()">
      <summary>
        <span class="title">{{ title() }}</span>
        @if (hint()) {
          <span class="hint">{{ hint() }}</span>
        }
        <i class="icon icon-common icon-angle-down" aria-hidden="true"></i>
      </summary>
      <div class="body"><ng-content /></div>
    </details>
  `,
  styles: `
    :host {
      display: block;
    }

    details {
      border: 1px solid var(--dome-border);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
    }

    details[open] {
      border-left: 3px solid var(--dome-orange);
    }

    summary {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 0 var(--space-3);
      padding: var(--space-3) var(--space-5);
      list-style: none;
    }

    summary::-webkit-details-marker {
      display: none;
    }

    summary:hover .title {
      text-decoration: underline;
      text-underline-offset: 3px;
    }

    .hint {
      grid-row: 2;
      color: var(--dome-muted);
      font-size: var(--text-sm);
      font-weight: 400;
    }

    .icon {
      grid-row: 1 / -1;
      grid-column: 2;
      transition: rotate 0.15s;
    }

    details[open] .icon {
      rotate: 180deg;
    }

    .body {
      padding: 0 var(--space-5) var(--space-4);
    }
  `,
})
export class Fold {
  readonly title = input.required<string>();
  readonly hint = input('');
  readonly startOpen = input(false, { transform: booleanAttribute });
}
