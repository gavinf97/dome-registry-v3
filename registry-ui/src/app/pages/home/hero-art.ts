import { Component } from '@angular/core';

/**
 * Faint record rows on either side of the search box, drawn like the Registry mark. The
 * Observatory has its network in the same place. Decoration only.
 */
@Component({
  selector: 'app-hero-art',
  template: `
    <svg viewBox="0 0 320 340" width="320" height="340" aria-hidden="true" focusable="false">
      @for (row of rows; track row.y) {
        <g [attr.transform]="'translate(' + row.x + ' ' + row.y + ')'" [attr.opacity]="row.fade">
          <rect x="0.5" y="0.5" [attr.width]="row.w" height="43" rx="8" />
          <line x1="22" y1="22" [attr.x2]="row.end" y2="22" />
          <circle class="first" [class.is-hot]="row.hot" cx="22" cy="22" r="5" />
          <circle [attr.cx]="row.end" cy="22" r="3.5" />
        </g>
      }
      @for (link of links; track link) {
        <path [attr.d]="link" opacity="0.8" />
      }
    </svg>
  `,
  styles: `
    svg {
      display: block;
    }
    rect,
    line,
    path {
      fill: none;
      stroke: var(--dome-pale);
      stroke-width: 1.5;
    }
    circle {
      fill: var(--dome-pale);
    }
    .first {
      stroke: var(--dome-surface);
      stroke-width: 3;
    }
    .is-hot {
      fill: var(--dome-orange);
    }
  `,
})
export class HeroArt {
  protected readonly rows = [
    { x: -60, y: 12, w: 270, end: 190, hot: false, fade: 0.55 },
    { x: 6, y: 78, w: 280, end: 226, hot: true, fade: 1 },
    { x: -80, y: 144, w: 290, end: 170, hot: false, fade: 0.85 },
    { x: -40, y: 210, w: 240, end: 150, hot: false, fade: 0.7 },
    { x: 10, y: 276, w: 170, end: 120, hot: true, fade: 0.5 },
  ];
  protected readonly links = ['M28 106V270', 'M130 37C150 70 200 70 230 95', 'M93 170C98 190 105 212 109 227'];
}
