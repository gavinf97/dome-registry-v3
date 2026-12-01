import { Component } from '@angular/core';

/**
 * Record rows on either side of the search box, drawn like the Registry mark. The Observatory has
 * its network in the same place. Decoration only.
 */
@Component({
  selector: 'app-hero-art',
  template: `
    <svg viewBox="0 0 360 500" width="360" height="500" aria-hidden="true" focusable="false">
      @for (link of links; track link) {
        <path [attr.d]="link" />
      }
      @for (row of rows; track row.y) {
        <g [attr.transform]="'translate(' + row.x + ' ' + row.y + ')'" [attr.opacity]="row.fade">
          <rect x="0.5" y="0.5" [attr.width]="row.w" height="51" rx="10" />
          <line x1="26" y1="26" [attr.x2]="row.end" y2="26" />
          <circle [class.is-hot]="row.hot" cx="26" cy="26" r="6" />
          <circle [attr.cx]="row.end" cy="26" r="4" />
        </g>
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
      stroke-width: 1.75;
    }
    rect {
      fill: var(--dome-surface);
    }
    circle {
      fill: var(--dome-pale);
    }
    .is-hot {
      fill: var(--dome-orange);
    }
  `,
})
export class HeroArt {
  protected readonly rows = [
    { x: -70, y: 8, w: 270, end: 210, hot: false, fade: 0.55 },
    { x: 4, y: 84, w: 276, end: 226, hot: true, fade: 0.85 },
    { x: 16, y: 160, w: 310, end: 262, hot: false, fade: 1 },
    { x: -50, y: 236, w: 330, end: 240, hot: true, fade: 1 },
    { x: 24, y: 312, w: 250, end: 196, hot: false, fade: 0.9 },
    { x: -60, y: 388, w: 280, end: 200, hot: false, fade: 0.7 },
    { x: 8, y: 446, w: 170, end: 120, hot: true, fade: 0.45 },
  ];
  protected readonly links = ['M140 34C170 60 200 80 230 110', 'M230 110C262 130 270 150 278 186', 'M42 186V338', 'M190 262C205 290 212 310 220 338', 'M50 338C60 400 44 440 34 474'];
}
