import { Component, input } from '@angular/core';

let next = 0;

/** A notice across the whole page, between the head of an entry and what follows. */
@Component({
  selector: 'app-notice-band',
  template: `
    <section [class]="tone()" [attr.aria-labelledby]="id">
      <div>
        <i class="icon icon-common" [class]="'icon-' + icon()" aria-hidden="true"></i>
        <div>
          <h2 [id]="id">{{ heading() }}</h2>
          <p class="why">{{ reason() }}</p>
          <p class="who"><ng-content /></p>
        </div>
      </div>
    </section>
  `,
  styles: `
    section {
      background: var(--dome-pale);
      color: var(--dome-navy-deep);
    }
    section > div {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: var(--space-4);
      align-items: start;
      max-width: 1280px;
      margin: 0 auto;
      padding: var(--space-4);
    }
    @media (min-width: 768px) {
      section > div {
        padding-inline: var(--space-5);
      }
    }
    .icon {
      font-size: 2rem;
      line-height: 1.1;
    }
    h2 {
      margin-bottom: var(--space-1);
      color: inherit;
      font-size: var(--text-xl);
    }
    p {
      max-width: var(--measure);
      margin: 0;
    }
    .why {
      margin-bottom: var(--space-1);
    }
    .who {
      font-size: var(--text-sm);
    }
    .is-danger {
      background: var(--dome-danger);
      color: var(--dome-surface);
    }
    .is-caution {
      background: var(--dome-caution);
      color: var(--dome-surface);
    }
  `,
})
export class NoticeBand {
  readonly heading = input.required<string>();
  readonly reason = input.required<string>();
  readonly icon = input('info');
  readonly tone = input('');
  protected readonly id = `notice-${next++}`;
}
