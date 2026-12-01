import { Component, DestroyRef, ElementRef, computed, inject, input, linkedSignal, output, viewChild } from '@angular/core';

export interface Years {
  from: number;
  to: number;
}

/**
 * Two handles on one track, with a column for each year above it and a box for each end. The page
 * hears of a change when a handle is let go, so a drag makes one search.
 */
@Component({
  selector: 'app-year-range',
  template: `
    <div class="years" [style.--steps]="steps()">
      <div class="columns" aria-hidden="true">
        @for (c of columns(); track c.year) {
          <span
            [class.is-in]="c.year >= shown().from && c.year <= shown().to"
            [style.height.%]="c.height"
            [title]="c.year + ': ' + c.count"
          ></span>
        }
      </div>
      <div #track class="track" (pointerdown)="byKey = false; jump($event)">
        <div class="fill" [style.left]="place(shown().from)" [style.right]="placeEnd(shown().to)"></div>
        <input
          type="range"
          aria-label="First year"
          [class.is-top]="shown().from > middle()"
          [min]="min()"
          [max]="max()"
          [value]="shown().from"
          [disabled]="!steps()"
          (input)="slide($event, 'from')"
          (keydown)="byKey = true"
          (change)="settle()"
        />
        <input
          type="range"
          aria-label="Last year"
          [min]="min()"
          [max]="max()"
          [value]="shown().to"
          [disabled]="!steps()"
          (input)="slide($event, 'to')"
          (keydown)="byKey = true"
          (change)="settle()"
        />
      </div>
      <div class="boxes">
        <label>
          <span>From</span>
          <input class="input" type="number" inputmode="numeric" step="1" [min]="min()" [max]="max()" [value]="shown().from" (change)="type($event, 'from')" />
        </label>
        <label>
          <span>To</span>
          <input class="input" type="number" inputmode="numeric" step="1" [min]="min()" [max]="max()" [value]="shown().to" (change)="type($event, 'to')" />
        </label>
      </div>
    </div>
  `,
  styles: `
    .years {
      --thumb: 24px;
      --step: calc((100% - var(--thumb)) / max(var(--steps), 1));
    }

    /* Each column stands over the place of its year on the track. */
    .columns {
      display: flex;
      align-items: flex-end;
      height: 56px;
      margin-inline: calc(var(--thumb) / 2 - var(--step) / 2);
    }

    .columns span {
      flex: 1 1 0;
      min-width: 0;
      margin-inline: 1px;
      border-radius: 1px 1px 0 0;
      background: var(--dome-border);
    }

    .columns .is-in {
      background: var(--dome-navy);
    }

    .track {
      position: relative;
      height: 28px;
      cursor: pointer;
      touch-action: pan-y;
    }

    .track::before,
    .fill {
      content: '';
      position: absolute;
      top: 12px;
      height: 4px;
      border-radius: 2px;
    }

    .track::before {
      inset-inline: calc(var(--thumb) / 2);
      background: var(--dome-border);
    }

    .fill {
      background: var(--dome-orange);
    }

    .track input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 28px;
      margin: 0;
      background: none;
      pointer-events: none;
      appearance: none;
    }

    .track input.is-top {
      z-index: 1;
    }

    .track input:focus-visible {
      z-index: 2;
      outline: 0;
    }

    .track input::-webkit-slider-runnable-track {
      height: 28px;
      background: none;
    }

    .track input::-moz-range-track {
      background: none;
    }

    .track input::-webkit-slider-thumb {
      width: var(--thumb);
      height: var(--thumb);
      margin-top: 2px;
      border: 3px solid var(--dome-surface);
      border-radius: 50%;
      outline: 1px solid var(--dome-navy);
      background: var(--dome-navy);
      cursor: grab;
      pointer-events: auto;
      appearance: none;
    }

    .track input::-moz-range-thumb {
      box-sizing: border-box;
      width: var(--thumb);
      height: var(--thumb);
      border: 3px solid var(--dome-surface);
      border-radius: 50%;
      outline: 1px solid var(--dome-navy);
      background: var(--dome-navy);
      cursor: grab;
      pointer-events: auto;
    }

    .track input:focus-visible::-webkit-slider-thumb {
      outline: 3px solid var(--dome-focus);
    }

    .track input:focus-visible::-moz-range-thumb {
      outline: 3px solid var(--dome-focus);
    }

    .boxes {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-3);
      margin-top: var(--space-2);
    }

    .boxes span {
      display: block;
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }

    .boxes .input {
      min-height: 40px;
      padding-right: var(--space-1);
    }
  `,
})
export class YearRange {
  readonly min = input.required<number>();
  readonly max = input.required<number>();
  readonly from = input.required<number>();
  readonly to = input.required<number>();
  readonly counts = input<readonly { year: number; count: number }[]>([]);
  readonly changed = output<Years>();

  protected byKey = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');

  /** What the handles show. It moves with a drag and goes back to the address when that changes. */
  protected readonly shown = linkedSignal<Years>(() => {
    const from = this.clamp(this.from());
    const to = this.clamp(this.to());
    return { from: Math.min(from, to), to: Math.max(from, to) };
  });
  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected readonly steps = computed(() => this.max() - this.min());
  protected readonly middle = computed(() => (this.min() + this.max()) / 2);

  protected readonly columns = computed(() => {
    const counts = new Map(this.counts().map((c) => [c.year, c.count]));
    const most = Math.max(1, ...this.counts().map((c) => c.count));
    return Array.from({ length: this.steps() + 1 }, (_, i) => {
      const year = this.min() + i;
      const count = counts.get(year) ?? 0;
      return { year, count, height: count ? Math.max(4, (100 * count) / most) : 0 };
    });
  });

  protected place(year: number): string {
    return `calc(var(--thumb) / 2 + ${year - this.min()} * var(--step))`;
  }

  protected placeEnd(year: number): string {
    return `calc(var(--thumb) / 2 + ${this.max() - year} * var(--step))`;
  }

  /** A handle stops at the other one. */
  protected slide(event: Event, end: keyof Years): void {
    const box = event.target as HTMLInputElement;
    this.move(end, Number(box.value));
    box.value = String(this.shown()[end]);
  }

  protected type(event: Event, end: keyof Years): void {
    const box = event.target as HTMLInputElement;
    const year = Math.round(Number(box.value));
    if (box.value.trim() && Number.isFinite(year)) this.move(end, year);
    // The value may not have changed, so the box is put right here.
    box.value = String(this.shown()[end]);
    this.commit();
  }

  /** A press on the track moves the nearer handle. */
  protected jump(event: PointerEvent): void {
    if (event.target instanceof HTMLInputElement || !this.steps() || event.button) return;
    const { left, width } = this.track().nativeElement.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (event.clientX - left - 12) / (width - 24)));
    const year = Math.round(this.min() + share * this.steps());
    const { from, to } = this.shown();
    this.move(Math.abs(year - from) < Math.abs(year - to) || year < from ? 'from' : 'to', year);
    this.commit();
  }

  /** A held arrow key changes the year many times. One search follows when it rests. */
  protected settle(): void {
    clearTimeout(this.timer);
    if (this.byKey) this.timer = setTimeout(() => this.commit(), 250);
    else this.commit();
  }

  protected commit(): void {
    const { from, to } = this.shown();
    if (from !== this.from() || to !== this.to()) this.changed.emit({ from, to });
  }

  private move(end: keyof Years, year: number): void {
    const { from, to } = this.shown();
    const inside = this.clamp(year);
    this.shown.set(end === 'from' ? { from: Math.min(inside, to), to } : { from, to: Math.max(inside, from) });
  }

  private clamp(year: number): number {
    return Math.min(this.max(), Math.max(this.min(), year));
  }
}
