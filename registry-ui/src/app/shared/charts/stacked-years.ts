import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { columnPath } from './column-chart';
import { Split } from './years';

const HEIGHT = 246;
const PAD = { top: 24, right: 4, bottom: 36, left: 4 };
const MAX_BAR = 44;

/** Entries by year, with AI assisted below and entries by people above. */
@Component({
  selector: 'app-stacked-years',
  template: `
    <ul aria-hidden="true">
      <li><span class="swatch ai"></span>AI assisted</li>
      <li><span class="swatch human"></span>By people</li>
    </ul>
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
          <title>{{ bar.label }}: {{ bar.ai }} AI assisted, {{ bar.human }} by people</title>
          <rect class="hit" [attr.x]="bar.slot" y="0" [attr.width]="bar.slotWidth" [attr.height]="baseline" />
          <path class="ai" [class.is-dim]="active() && active() !== bar.label" [attr.d]="bar.aiPath" />
          <path class="human" [class.is-dim]="active() && active() !== bar.label" [attr.d]="bar.humanPath" />
          @if (bar.total && bar.showValue) {
            <text class="value" [attr.x]="bar.centre" [attr.y]="bar.top - 6">{{ bar.total }}</text>
          }
          @if (bar.showLabel) {
            <text [attr.x]="bar.labelX" [attr.y]="baseline + 20">{{ bar.label }}</text>
          }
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
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-4);
      max-width: none;
      margin: 0 0 var(--space-2);
      padding: 0;
      list-style: none;
      font-size: var(--text-sm);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: 0;
    }
    .swatch {
      width: 12px;
      height: 12px;
      border-radius: 2px;
    }
    .swatch.ai {
      background: var(--dome-navy);
    }
    .swatch.human {
      background: var(--dome-orange);
    }
    .base {
      stroke: var(--dome-muted);
    }
    .hit {
      fill: transparent;
    }
    .ai {
      fill: var(--dome-navy);
    }
    .human {
      fill: var(--dome-orange);
    }
    .is-dim {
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
  `,
})
export class StackedYears {
  readonly data = input.required<readonly Split[]>();
  readonly summary = input.required<string>();

  protected readonly height = HEIGHT;
  protected readonly baseline = HEIGHT - PAD.bottom;
  protected readonly width = signal(600);
  protected readonly active = signal('');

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

  protected readonly bars = computed(() => {
    const data = this.data();
    const slotWidth = (this.width() - PAD.left - PAD.right) / Math.max(1, data.length);
    const barWidth = Math.min(MAX_BAR, Math.max(3, slotWidth - 4));
    const max = Math.max(1, ...data.map((d) => d.ai + d.human));
    const step = Math.max(1, Math.ceil(44 / slotWidth));
    const scale = (this.baseline - PAD.top) / max;
    return data.map((d, i) => {
      const slot = PAD.left + i * slotWidth;
      const x = slot + (slotWidth - barWidth) / 2;
      const aiHeight = d.ai * scale;
      const humanHeight = d.human * scale;
      const total = d.ai + d.human;
      const top = this.baseline - aiHeight - humanHeight;
      const flat = `M${x} ${this.baseline}v${-aiHeight}h${barWidth}v${aiHeight}Z`;
      return {
        ...d,
        slot,
        slotWidth,
        total,
        top,
        centre: slot + slotWidth / 2,
        showLabel: (data.length - 1 - i) % step === 0,
        // Where numbers would touch, only the largest is written.
        showValue: slotWidth >= String(max).length * 8 + 2 || total === max,
        labelX: Math.min(this.width() - 18, Math.max(18, slot + slotWidth / 2)),
        aiPath: aiHeight ? (humanHeight ? flat : columnPath(x, top, barWidth, aiHeight)) : '',
        humanPath: columnPath(x, top, barWidth, humanHeight),
      };
    });
  });
}
