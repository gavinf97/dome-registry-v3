import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, signal, viewChild } from '@angular/core';

/** Cards in one row that slides sideways, so that the page stays short with any number of them. */
@Component({
  selector: 'app-card-row',
  template: `
    <div class="row" #row (scroll)="look()"><ng-content /></div>
    @if (before() || after()) {
      <div class="arrows">
        <button type="button" class="button button-small" [disabled]="!before()" (click)="slide(-1)">
          <i class="icon icon-common icon-angle-left" aria-hidden="true"></i> Previous<span class="visually-hidden"> {{ what() }}</span>
        </button>
        <button type="button" class="button button-small" [disabled]="!after()" (click)="slide(1)">
          Next<span class="visually-hidden"> {{ what() }}</span> <i class="icon icon-common icon-angle-right" aria-hidden="true"></i>
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .row {
      position: relative;
      display: grid;
      grid-auto-columns: min(100%, 21rem);
      grid-auto-flow: column;
      gap: var(--space-5);
      overflow-x: auto;
      scroll-snap-type: x proximity;
      scrollbar-width: thin;
    }
    .row ::ng-deep > * {
      scroll-snap-align: start;
    }
    .arrows {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-3);
      margin-top: var(--space-3);
    }
  `,
})
export class CardRow {
  /** What the cards are, for the names of the buttons. */
  readonly what = input.required<string>();
  protected readonly before = signal(false);
  protected readonly after = signal(false);
  private readonly row = viewChild.required<ElementRef<HTMLElement>>('row');

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const row = this.row().nativeElement;
      const size = new ResizeObserver(() => this.look());
      const cards = new MutationObserver(() => this.look());
      size.observe(row);
      cards.observe(row, { childList: true });
      destroyed.onDestroy(() => {
        size.disconnect();
        cards.disconnect();
      });
    });
  }

  protected look(): void {
    const row = this.row().nativeElement;
    this.before.set(row.scrollLeft > 1);
    this.after.set(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
  }

  protected slide(way: 1 | -1): void {
    const row = this.row().nativeElement;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollBy({ left: way * row.clientWidth, behavior: calm ? 'auto' : 'smooth' });
  }
}
