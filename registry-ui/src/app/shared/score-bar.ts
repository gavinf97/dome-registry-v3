import { Component, computed, input } from '@angular/core';
import { Score } from '../core/api/types';

/** "17 of 21 fields reported" with one navy bar. The API computes the number. */
@Component({
  selector: 'app-score-bar',
  template: `
    <p class="words" [class.is-large]="large()">
      <strong>{{ score().total }} of {{ score().max }}</strong> fields reported
    </p>
    <div class="track" aria-hidden="true"><div class="fill" [style.width.%]="percent()"></div></div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .words {
      margin: 0 0 var(--space-1);
      color: var(--dome-ink);
      font-size: var(--text-sm);
      line-height: 1.4;
    }
    .words strong {
      color: var(--dome-navy);
    }
    .words.is-large {
      font-size: var(--text-lg);
    }
    .track {
      height: 8px;
      overflow: hidden;
      border: 1px solid var(--dome-navy);
      border-radius: 4px;
      background: var(--dome-surface);
    }
    .fill {
      height: 100%;
      background: var(--dome-navy);
    }
  `,
})
export class ScoreBar {
  readonly score = input.required<Pick<Score, 'total' | 'max'>>();
  readonly large = input(false);
  protected readonly percent = computed(() => {
    const { total, max } = this.score();
    return max ? (100 * total) / max : 0;
  });
}
