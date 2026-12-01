import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface Ranked {
  label: string;
  value: number;
  /** Words for the number, when the number alone is not enough. */
  text?: string;
  link?: string;
  /** Drawn in orange, with the same words. */
  marked?: boolean;
}

/** A ranked list with a bar under each name. It is a list, so it reads as one without the bars. */
@Component({
  selector: 'app-ranked-bars',
  imports: [RouterLink],
  template: `
    <ol>
      @for (row of rows(); track row.label) {
        <li>
          <span class="line">
            @if (row.link; as to) {
              <a [routerLink]="to">{{ row.label }}</a>
            } @else {
              <span>{{ row.label }}</span>
            }
            <strong>{{ row.text ?? row.value }}</strong>
          </span>
          <span class="track" aria-hidden="true">
            <span class="bar" [class.is-marked]="row.marked" [style.width.%]="row.width"></span>
          </span>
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
      margin: 0 0 var(--space-3);
    }
    .line {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-4);
      margin-bottom: 2px;
      font-size: var(--text-sm);
    }
    .line > :first-child {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    strong {
      flex: none;
      color: var(--dome-navy);
      font-variant-numeric: tabular-nums;
    }
    .track {
      display: block;
      height: 10px;
      overflow: hidden;
      border-radius: 5px;
      background: var(--dome-navy-tint);
    }
    .bar {
      display: block;
      height: 100%;
      min-width: 3px;
      border-radius: 5px;
      background: var(--dome-navy);
    }
    .bar.is-marked {
      background: var(--dome-orange);
    }
  `,
})
export class RankedBars {
  readonly data = input.required<readonly Ranked[]>();
  /** The value of a full bar. The largest value when it is left out. */
  readonly max = input<number>();

  protected readonly rows = computed(() => {
    const max = this.max() ?? Math.max(1, ...this.data().map((d) => d.value));
    return this.data().map((d) => ({ ...d, width: Math.min(100, (100 * d.value) / max) }));
  });
}
