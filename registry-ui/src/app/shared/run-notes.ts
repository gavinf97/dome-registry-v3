import { Component, computed, input } from '@angular/core';
import { CopilotReview, CopilotWarning } from '../core/api/types';
import { pathCode, pathLabel } from '../core/dome/fields';

const KINDS: Record<CopilotReview['kind'], string> = {
  wrong: 'Draft did not match the paper',
  unsupported: 'Not supported by the paper',
  contradiction: 'May disagree with each other',
  repeated: 'May say the same thing',
  wrong_field: 'May belong in another field',
  missed: 'Something may be missing',
  other_model: 'May be about another model',
};

/** What DOME Copilot found odd in the paper, and what its final check of all answers found. */
@Component({
  selector: 'app-run-notes',
  template: `
    @if (warnings().length) {
      <div class="notice is-caution">
        <p class="title titled" role="heading" [attr.aria-level]="level()"><i class="icon icon-common icon-exclamation-triangle" aria-hidden="true"></i>{{ heading() }}</p>
        <ul>
          @for (w of warnings(); track w.text) {
            <li>{{ w.text }}{{ pages(w) }}</li>
          }
        </ul>
      </div>
    }
    @if (toCheck().length) {
      <div class="notice is-caution">
        <p class="title titled" role="heading" [attr.aria-level]="level()"><i class="icon icon-common icon-list" aria-hidden="true"></i>Please look at these answers</p>
        <p>DOME Copilot could not settle these against the paper, so check them yourself.</p>
        <ul>
          @for (r of toCheck(); track $index) {
            <li><strong>{{ names(r) }}.</strong> {{ kind(r) }}.{{ r.reason ? ' ' + r.reason : '' }}</li>
          }
        </ul>
      </div>
    }
    @if (changed().length) {
      <details class="notice">
        <summary>{{ changed().length }} {{ changed().length === 1 ? 'answer was' : 'answers were' }} improved in the final check</summary>
        <ul>
          @for (r of changed(); track $index) {
            <li><strong>{{ names(r) }}.</strong>{{ r.reason ? ' ' + r.reason : '' }}</li>
          }
        </ul>
      </details>
    }
  `,
  styles: `
    ul {
      margin: 0;
      padding-left: 1.2em;
    }

    .title {
      margin-bottom: var(--space-2);
    }

    .title,
    summary {
      font-weight: 700;
    }

    summary {
      cursor: pointer;
    }
  `,
})
export class RunNotes {
  readonly warnings = input<readonly CopilotWarning[]>([]);
  readonly reviews = input<readonly CopilotReview[]>([]);
  readonly heading = input('Check this paper');
  /** The level of the titles, which depends on the page. */
  readonly level = input(2);
  protected readonly toCheck = computed(() => this.reviews().filter((r) => !r.changed));
  protected readonly changed = computed(() => this.reviews().filter((r) => r.changed));

  protected kind(review: CopilotReview): string {
    return KINDS[review.kind] ?? 'Check this answer';
  }

  protected names(review: CopilotReview): string {
    return review.paths.map((p) => `${pathCode(p)} ${pathLabel(p)}`).join(', ');
  }

  protected pages({ pages }: CopilotWarning): string {
    if (!pages.length) return '';
    return pages.length === 1 ? ` See page ${pages[0]}.` : ` See pages ${pages.join(', ')}.`;
  }
}
