import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';

export interface YearMean {
  year: string;
  mean: number;
  entries: number;
}

const HEIGHT = 262;
const PAD = { top: 18, right: 22, bottom: 34, left: 40 };
/** A mean of fewer entries than this says little, so its point is hollow. */
const FEW = 5;

/** The mean of each year as a line. The scale may start above nothing, and then the chart says so. */
@Component({
  selector: 'app-mean-years',
  template: `
    <svg
      role="img"
      [attr.aria-label]="summary() + ' ' + note()"
      [attr.width]="width()"
      [attr.height]="height"
      [attr.viewBox]="'0 0 ' + width() + ' ' + height"
    >
      @for (tick of ticks(); track tick.value) {
        <line class="grid" [attr.x1]="pad.left" [attr.x2]="width()" [attr.y1]="tick.y" [attr.y2]="tick.y" />
        <text class="tick" [attr.x]="pad.left - 8" [attr.y]="tick.y + 5">{{ tick.value }}</text>
      }
      @for (piece of lines(); track piece) {
        <path class="line" [attr.d]="piece" />
      }
      @for (point of points(); track point.year) {
        <g>
          <title>{{ point.year }}: {{ point.mean.toFixed(1) }} of {{ max() }}, from {{ point.entries }} entries</title>
          <circle class="hit" [attr.cx]="point.x" [attr.cy]="point.y" r="14" />
          <circle class="point" [class.is-few]="point.entries < few" [attr.cx]="point.x" [attr.cy]="point.y" r="5" />
          @if (point.showLabel) {
            <text [attr.x]="point.x" [attr.y]="height - 10">{{ point.year }}</text>
          }
        </g>
      }
    </svg>
    <p aria-hidden="true">{{ note() }}</p>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      overflow: hidden;
    }
    svg {
      display: block;
    }
    .grid {
      stroke: var(--dome-border);
    }
    .line {
      fill: none;
      stroke: var(--dome-navy);
      stroke-width: 2.5;
      stroke-linejoin: round;
    }
    .hit {
      fill: transparent;
    }
    .point {
      fill: var(--dome-navy);
      stroke: var(--dome-navy);
      stroke-width: 2;
    }
    .point.is-few {
      fill: var(--dome-surface);
    }
    text {
      fill: var(--dome-ink);
      font-size: 14px;
      text-anchor: middle;
    }
    .tick {
      fill: var(--dome-muted);
      text-anchor: end;
    }
    p {
      margin: var(--space-2) 0 0;
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }
  `,
})
export class MeanYears {
  readonly data = input.required<readonly YearMean[]>();
  readonly max = input(21);
  readonly summary = input.required<string>();

  protected readonly height = HEIGHT;
  protected readonly pad = PAD;
  protected readonly few = FEW;
  protected readonly width = signal(600);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyed = inject(DestroyRef);
    afterNextRender({ read: () => this.fit(host.clientWidth) });
    afterNextRender(() => {
      const observer = new ResizeObserver(([entry]) => this.fit(entry.contentRect.width));
      observer.observe(host);
      destroyed.onDestroy(() => observer.disconnect());
    });
  }

  private fit(width: number): void {
    if (width) this.width.set(Math.max(200, Math.floor(width)));
  }

  protected readonly years = computed(() =>
    this.data()
      .filter((d) => /^\d{4}$/.test(d.year) && d.entries > 0)
      .sort((a, b) => Number(a.year) - Number(b.year)),
  );
  /** The scale starts at the whole number below the lowest year, with room for at least four fields. */
  protected readonly start = computed(() => {
    const lowest = Math.min(this.max(), ...this.years().map((d) => d.mean));
    return Math.max(0, Math.min(Math.floor(lowest) - 1, this.max() - 4));
  });
  protected readonly note = computed(() => {
    const scale = this.start() > 0 ? `The scale runs from ${this.start()} to ${this.max()} fields.` : '';
    const hollow = this.years().some((d) => d.entries < FEW) ? `A hollow point is a year with fewer than ${FEW} entries.` : '';
    return [scale, hollow].filter(Boolean).join(' ');
  });

  private readonly bottom = HEIGHT - PAD.bottom;
  private y(value: number): number {
    return this.bottom - ((value - this.start()) / (this.max() - this.start())) * (this.bottom - PAD.top);
  }

  protected readonly ticks = computed(() => {
    const span = this.max() - this.start();
    const step = Math.max(1, Math.ceil(span / 5));
    return Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => {
      const value = this.max() - i * step;
      return { value, y: this.y(value) };
    });
  });

  protected readonly points = computed(() => {
    const years = this.years();
    if (!years.length) return [];
    const first = Number(years[0].year);
    const span = Math.max(1, Number(years[years.length - 1].year) - first);
    const from = PAD.left + 22;
    const each = (this.width() - PAD.right - from) / span;
    const step = Math.max(1, Math.ceil(44 / each));
    const last = first + span;
    return years.map((d) => ({
      ...d,
      x: years.length === 1 ? (from + this.width() - PAD.right) / 2 : from + (Number(d.year) - first) * each,
      y: this.y(d.mean),
      showLabel: (last - Number(d.year)) % step === 0,
    }));
  });

  /** A year without entries breaks the line. */
  protected readonly lines = computed(() => {
    const pieces: string[] = [];
    let before = NaN;
    for (const p of this.points()) {
      const at = `${p.x} ${p.y}`;
      if (Number(p.year) === before + 1) pieces[pieces.length - 1] += `L${at}`;
      else pieces.push(`M${at}`);
      before = Number(p.year);
    }
    return pieces.filter((d) => d.includes('L'));
  });
}
