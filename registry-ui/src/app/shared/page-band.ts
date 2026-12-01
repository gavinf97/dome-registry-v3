import { Component, input } from '@angular/core';

/** The navy head of a page where people work: an icon, the title, one sentence, and its actions. */
@Component({
  selector: 'app-page-band',
  template: `
    <header class="band-head">
      <div class="inner">
        <div class="words">
          <ng-content select="[above]" />
          <h1 class="titled is-orange">
            @if (icon()) {
              <i class="icon icon-common" [class]="'icon-' + icon()" aria-hidden="true"></i>
            }
            <span>{{ heading() }}</span>
          </h1>
          @if (text()) {
            <p>{{ text() }}</p>
          }
          <ng-content />
        </div>
        <ng-content select="[action]" />
      </div>
    </header>
  `,
  styles: `
    .band-head {
      --dome-focus: var(--dome-orange);

      border-bottom: 3px solid var(--dome-orange);
      background: var(--dome-navy);
      color: var(--dome-pale);
    }
    .inner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3) var(--space-5);
      max-width: 1200px;
      margin: 0 auto;
      padding: var(--space-5) var(--space-4);
    }
    @media (min-width: 768px) {
      .inner {
        padding-inline: var(--space-5);
      }
    }
    .words {
      flex: 1 1 20rem;
      min-width: 0;
    }
    h1 {
      margin: 0;
      color: var(--dome-surface);
      font-size: clamp(1.4rem, 3vw, 1.85rem);
    }
    h1 > span {
      min-width: 0;
    }
    p {
      max-width: var(--measure);
      margin: var(--space-2) 0 0;
    }
  `,
})
export class PageBand {
  readonly heading = input.required<string>();
  readonly icon = input('');
  readonly text = input('');
}
