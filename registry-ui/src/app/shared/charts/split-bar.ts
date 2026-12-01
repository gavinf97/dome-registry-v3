import { DecimalPipe, PercentPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';

/** How many entries were drafted with AI and how many by people. */
@Component({
  selector: 'app-split-bar',
  imports: [DecimalPipe, PercentPipe],
  template: `
    <div class="bar" aria-hidden="true">
      <span class="ai" [style.flex-grow]="ai()"></span>
      <span class="human" [style.flex-grow]="human()"></span>
    </div>
    <ul>
      <li>
        <span class="swatch ai" aria-hidden="true"></span>
        <span><strong>{{ ai() | number }}</strong> AI assisted ({{ share() | percent }})</span>
      </li>
      <li>
        <span class="swatch human" aria-hidden="true"></span>
        <span><strong>{{ human() | number }}</strong> by people ({{ 1 - share() | percent }})</span>
      </li>
    </ul>
  `,
  styles: `
    .bar {
      display: flex;
      gap: 2px;
      height: 22px;
      margin-bottom: var(--space-3);
      overflow: hidden;
      border-radius: var(--radius-control);
      background: var(--dome-surface);
    }
    .bar span {
      flex: 1 1 0;
    }
    .ai {
      background: var(--dome-navy);
    }
    .human {
      background: var(--dome-orange);
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-5);
      max-width: none;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: baseline;
      gap: var(--space-2);
      margin: 0;
    }
    .swatch {
      flex: none;
      width: 12px;
      height: 12px;
      border-radius: 2px;
    }
  `,
})
export class SplitBar {
  readonly ai = input.required<number>();
  readonly human = input.required<number>();
  protected readonly share = computed(() => this.ai() / Math.max(1, this.ai() + this.human()));
}
