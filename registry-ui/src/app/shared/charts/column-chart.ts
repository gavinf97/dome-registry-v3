import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';

export interface Column {
  label: string;
  value: number;
}

const HEIGHT = 246;
const PAD = { top: 24, right: 4, bottom: 54, left: 4 };
const MAX_BAR = 44;

/** Columns in one navy hue. The columns carry their values, and the summary says what the chart shows. */
@Component({
  selector: 'app-column-chart',
  template: `
    <svg
      role="img"
      [attr.aria-label]="summary()"
      [attr.width]="width()"
      [attr.height]="height"
      [attr.viewBox]="'0 0 ' + width() + ' ' + height"
    >
      <line class="base" [attr.x1]="0" [attr.x2]="width()" [attr.y1]="baseline" [attr.y2]="baseline" />
      @for (bar of bars(); track bar.label) {
        <g (mouseenter)="active.set(bar.label)" (mouseleave)="active.set('')">
          <title>{{ bar.label }}: {{ bar.value }}</title>
          <rect class="hit" [attr.x]="bar.slot" y="0" [attr.width]="bar.slotWidth" [attr.height]="baseline" />
          <path class="bar" [class.is-dim]="active() && active() !== bar.label" [attr.d]="bar.path" />
          @if (bar.value && bar.showValue) {
            <text class="value" [attr.x]="bar.centre" [attr.y]="bar.top - 6">{{ bar.value }}</text>
          }
          @if (bar.showLabel) {
            <text class="label" [attr.x]="bar.centre" [attr.y]="baseline + 20">{{ bar.label }}</text>
          }
        </g>
      }
      <text class="axis" [attr.x]="width() / 2" [attr.y]="height - 8">{{ axis() }}</text>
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
    .base {
      stroke: var(--dome-muted);
      stroke-width: 1;
    }
    .hit {
      fill: transparent;
    }
    .bar {
      fill: var(--dome-navy);
    }
    .bar.is-dim {
      opacity: 0.45;
    }
    text {
      fill: var(--dome-ink);
      font-size: 14px;
      text-anchor: middle;
    }
    .value {
      fill: var(--dome-navy);
      font-weight: 700;
    }
    .axis {
      fill: var(--dome-muted);
    }
  `,
})
export class ColumnChart {
  readonly data = input.required<readonly Column[]>();
  readonly axis = input.required<string>();
  readonly summary = input.required<string>();

  protected readonly height = HEIGHT;
  protected readonly baseline = HEIGHT - PAD.bottom;
  protected readonly width = signal(600);
  protected readonly active = signal('');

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

  protected readonly bars = computed(() => {
    const data = this.data();
    const inner = this.width() - PAD.left - PAD.right;
    const slotWidth = inner / Math.max(1, data.length);
    const barWidth = Math.min(MAX_BAR, Math.max(3, slotWidth - 4));
    const max = Math.max(1, ...data.map((d) => d.value));
    const most = String(max).length;
    const longest = Math.max(...data.map((d) => d.label.length), 1) * 8 + 8;
    // Labels that would touch are thinned evenly, always keeping the last one.
    const step = Math.max(1, Math.ceil(longest / slotWidth));
    return data.map((d, i) => {
      const slot = PAD.left + i * slotWidth;
      const x = slot + (slotWidth - barWidth) / 2;
      const h = ((this.baseline - PAD.top) * d.value) / max;
      const top = this.baseline - h;
      return {
        ...d,
        slot,
        slotWidth,
        top,
        centre: slot + slotWidth / 2,
        // Where numbers would touch, only the largest is written.
        showValue: slotWidth >= most * 8 + 4 || d.value === max,
        showLabel: (data.length - 1 - i) % step === 0,
        path: columnPath(x, top, barWidth, h),
      };
    });
  });
}

/** Rounded at the data end, square on the baseline. */
export function columnPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
}
