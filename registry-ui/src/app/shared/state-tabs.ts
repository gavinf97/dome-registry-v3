import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { stateLabel } from '../core/dome/labels';

export interface StateTab {
  /** The value in the address. Empty for the first view. */
  id: string;
  label: string;
  icon: string;
  tone: string;
  /** Null while it loads, undefined when there is nothing to count. */
  count?: number | null;
}

export const stateTab = (id: string, count?: number | null): StateTab => {
  const { text, icon, tone } = stateLabel(id);
  return { id, label: text, icon, tone, count };
};

/** One link for each state, with its icon, word, count and colour. The chosen one is filled. */
@Component({
  selector: 'app-state-tabs',
  imports: [RouterLink],
  template: `
    <nav [attr.aria-label]="label()">
      <ul>
        @for (t of tabs(); track t.id) {
          <li>
            <a
              [routerLink]="[]"
              [queryParams]="{ state: t.id || null, skip: null }"
              queryParamsHandling="merge"
              [class]="t.tone"
              [class.is-chosen]="t.id === active()"
              [attr.aria-current]="t.id === active() ? 'page' : null"
            >
              <i class="icon icon-common" [class]="'icon-' + t.icon" aria-hidden="true"></i>
              <span class="words">
                @if (t.count !== undefined) {
                  <span class="count">{{ t.count ?? '' }}</span>&ngsp;
                }
                <span class="word">{{ t.label }}</span>
              </span>
            </a>
          </li>
        }
      </ul>
    </nav>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--space-5);
    }
    ul {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.6rem), 1fr));
      gap: var(--space-3);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    a {
      --tone: var(--dome-muted);

      display: flex;
      align-items: center;
      gap: var(--space-3);
      height: 100%;
      min-height: 64px;
      padding: var(--space-2) var(--space-3);
      border: 2px solid var(--dome-border);
      border-bottom: 4px solid var(--tone);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
      color: var(--tone);
      text-decoration: none;
    }
    a.is-navy {
      --tone: var(--dome-navy);
    }
    a.is-caution {
      --tone: var(--dome-caution);
    }
    a.is-positive {
      --tone: var(--dome-positive);
    }
    a.is-danger {
      --tone: var(--dome-danger);
    }
    a:hover {
      border-color: var(--tone);
      color: var(--tone);
    }
    a:hover .word {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    a.is-chosen {
      border-color: var(--tone);
      background: var(--tone);
      color: var(--dome-surface);
    }
    .icon {
      flex: none;
      font-size: 1.35rem;
      line-height: 1;
    }
    .words {
      min-width: 0;
      line-height: 1.25;
    }
    .count,
    .word {
      display: block;
    }
    .count {
      min-height: 1.25em;
      font-size: var(--text-lg);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .word {
      font-size: var(--text-sm);
      font-weight: 700;
    }
  `,
})
export class StateTabs {
  readonly tabs = input.required<readonly StateTab[]>();
  readonly active = input.required<string>();
  readonly label = input('States');
}
