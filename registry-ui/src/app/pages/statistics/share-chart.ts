import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';

export interface Share {
  label: string;
  /** 0 to 1 */
  share: number;
}

const ROW = 46;
const BAR = 12;
const VALUE = 48;

/** One bar for each field, with its name above it, so names never run out of room on a phone. */
@Component({
  selector: 'app-share-chart',
  template: `
    <svg
      role="img"
      [attr.aria-label]="summary()"
      [attr.width]="width()"
      [attr.height]="height()"
      [attr.viewBox]="'0 0 ' + width() + ' ' + height()"
    >
      @for (row of rows(); track row.label) {
        <g [attr.transform]="'translate(0 ' + row.y + ')'">
          <text x="0" y="14">{{ row.label }}</text>
          <rect class="track" x="0.5" y="22.5" [attr.width]="track() - 1" [attr.height]="bar - 1" rx="4" />
          <rect class="bar" x="0" y="22" [attr.width]="row.length" [attr.height]="bar" rx="4" />
          <text class="value" [attr.x]="width()" y="33">{{ row.percent }}</text>
        </g>
      }
    </svg>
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
    text {
      fill: var(--dome-ink);
      font-size: 15px;
    }
    .value {
      fill: var(--dome-navy);
      font-weight: 700;
      text-anchor: end;
    }
    .track {
      fill: var(--dome-surface);
      stroke: var(--dome-border);
    }
    .bar {
      fill: var(--dome-navy);
    }
  `,
})
export class ShareChart {
  readonly data = input.required<readonly Share[]>();
  readonly summary = input.required<string>();

  protected readonly bar = BAR;
  protected readonly width = signal(480);
  protected readonly track = computed(() => this.width() - VALUE);
  protected readonly height = computed(() => this.data().length * ROW);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyed = inject(DestroyRef);
    // Measured before the first paint, so the chart is drawn once.
    afterNextRender({ read: () => this.fit(host.clientWidth) });
    afterNextRender(() => {
      const observer = new ResizeObserver(([entry]) => {
        this.fit(entry.contentRect.width);
      });
      observer.observe(host);
      destroyed.onDestroy(() => observer.disconnect());
    });
  }

  private fit(width: number): void {
    if (width) this.width.set(Math.max(200, Math.floor(width)));
  }

  protected readonly rows = computed(() =>
    this.data().map((d, i) => ({
      label: d.label,
      y: i * ROW,
      length: Math.max(0, this.track() * d.share),
      percent: `${Math.round(d.share * 100)}%`,
    })),
  );
}
