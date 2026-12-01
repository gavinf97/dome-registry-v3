import { Component, computed, input, output } from '@angular/core';

@Component({
  selector: 'app-pager',
  template: `
    @if (page() > 1 || !last()) {
      <nav class="pager" [attr.aria-label]="label()">
        <button type="button" class="button button-small" [disabled]="page() <= 1" (click)="go(page() - 1)">
          <i class="icon icon-common icon-angle-left" aria-hidden="true"></i> Previous
        </button>
        <span>Page {{ page() }}@if (more() === null) { of {{ pages() }}}</span>
        <button type="button" class="button button-small" [disabled]="last()" (click)="go(page() + 1)">
          Next <i class="icon icon-common icon-angle-right" aria-hidden="true"></i>
        </button>
      </nav>
    }
  `,
  styles: `
    .pager {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: var(--space-4);
      margin-top: var(--space-5);
    }
  `,
})
export class Pager {
  readonly total = input(0);
  /** Whether a next page exists, for a list that comes without a total. */
  readonly more = input<boolean | null>(null);
  readonly skip = input.required<number>();
  readonly limit = input.required<number>();
  readonly label = input('Pages of results');
  readonly skipChange = output<number>();

  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));
  protected readonly page = computed(() => Math.floor(this.skip() / this.limit()) + 1);
  protected readonly last = computed(() => !(this.more() ?? this.page() < this.pages()));

  protected go(page: number): void {
    this.skipChange.emit((page - 1) * this.limit());
  }
}
