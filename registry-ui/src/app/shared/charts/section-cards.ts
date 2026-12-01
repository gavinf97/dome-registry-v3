import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { Stats } from '../../core/api/types';
import { axisEnd, percent, sectionShares } from './shares';

/**
 * One card for each of D, O, M and E, with a bar for the share of entries that leave a field out.
 * Nearly every field is nearly always reported, so the part left out is what differs. The bars
 * start at nothing and share one scale, which is written above them.
 */
@Component({
  selector: 'app-section-cards',
  imports: [DecimalPipe],
  template: `
    <p class="scale">
      @if (any()) {
        The bars start at 0% and a full bar is {{ percent(end()) }} of entries.
      } @else {
        Every entry reports every field.
      }
    </p>
    <div class="cards">
      @for (card of cards(); track card.section.key) {
        <section class="banner-card" [attr.aria-labelledby]="'share-' + card.section.key">
          <div class="banner-card-head">
            <span class="letter" aria-hidden="true">{{ card.section.letter }}</span>
            <div>
              <h3 [id]="'share-' + card.section.key">{{ card.section.label }}</h3>
              <p>
                <strong>{{ card.meanDone | number: '1.1-1' }}</strong> of {{ card.section.fields.length }} fields reported on average
              </p>
            </div>
          </div>
          <div class="banner-card-body">
            <p class="column"><span>Field</span><span>Left out by</span></p>
            <ul>
              @for (field of card.fields; track field.path) {
                <li>
                  <span class="code-tile">{{ field.code }}</span>
                  <span class="name">{{ field.label }}</span>
                  <strong>{{ percent(field.left) }}</strong>
                  <span class="track" aria-hidden="true"><span class="bar" [style.width.%]="(100 * field.left) / end()"></span></span>
                </li>
              }
            </ul>
          </div>
        </section>
      }
    </div>
  `,
  styles: `
    .scale {
      margin-bottom: var(--space-4);
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr));
      gap: var(--space-5);
    }
    .banner-card-head p {
      margin: 0;
      color: var(--dome-pale);
      font-size: var(--text-sm);
    }
    .banner-card-head strong {
      color: var(--dome-surface);
    }
    .banner-card-body {
      padding-top: var(--space-4);
    }
    .column {
      display: flex;
      justify-content: space-between;
      margin-bottom: var(--space-2);
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }
    ul {
      max-width: none;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      gap: 0 var(--space-2);
      align-items: center;
      margin: 0;
      padding: var(--space-2) 0;
      border-top: 1px solid var(--dome-border);
    }
    li:last-child {
      padding-bottom: 0;
    }
    .code-tile {
      grid-row: span 2;
      align-self: start;
      margin-top: 2px;
    }
    strong {
      color: var(--dome-navy);
      font-variant-numeric: tabular-nums;
    }
    .track {
      grid-column: 2 / -1;
      height: 8px;
      margin: 3px 0 2px;
      overflow: hidden;
      border-radius: 4px;
      background: var(--dome-navy-tint);
    }
    .bar {
      display: block;
      height: 100%;
      border-radius: 4px;
      background: var(--dome-navy);
    }
  `,
})
export class SectionCards {
  readonly data = input.required<Stats['bySection']>();

  protected readonly percent = percent;
  protected readonly cards = computed(() => sectionShares(this.data()));
  private readonly largest = computed(() => Math.max(0, ...this.cards().flatMap((c) => c.fields.map((f) => f.left))));
  protected readonly any = computed(() => this.largest() > 0);
  protected readonly end = computed(() => axisEnd(this.largest()));
}
