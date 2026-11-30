import { Component, input } from '@angular/core';

/**
 * The DOME Copilot mark for small sizes. It has the geometry of assets/brand/copilot-mark.svg with
 * heavier lines, and it takes the colour of the text around it. Words always stand beside it.
 */
@Component({
  selector: 'app-copilot-mark',
  template: `
    <svg viewBox="9 6 64 64" [attr.width]="size()" [attr.height]="size()" aria-hidden="true" focusable="false">
      <g class="line">
        <path d="M36 21 Q40.6 39.4 59 44 Q40.6 48.6 36 67 Q31.4 48.6 13 44 Q31.4 39.4 36 21 Z" />
        <path d="M61 10 Q62.76 16.24 69 18 Q62.76 19.76 61 26 Q59.24 19.76 53 18 Q59.24 16.24 61 10 Z" />
        <path d="M36 44 61 18M36 21v46M13 44h46" />
      </g>
      <circle class="dot" cx="36" cy="21" r="3.2" />
      <circle class="dot" cx="59" cy="44" r="3.2" />
      <circle class="dot" cx="36" cy="66" r="3.2" />
      <circle class="dot" cx="13" cy="44" r="3.2" />
      <circle class="hot" cx="36" cy="44" r="5.5" />
      <circle class="hot" cx="61" cy="18" r="4.5" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      vertical-align: -0.3em;
    }

    .line {
      fill: none;
      stroke: currentColor;
      stroke-width: 2.4;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .dot {
      fill: currentColor;
    }

    .hot {
      fill: var(--dome-orange);
    }
  `,
})
export class CopilotMark {
  readonly size = input(24);
}
