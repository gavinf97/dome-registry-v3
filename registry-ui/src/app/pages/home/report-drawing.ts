import { Component } from '@angular/core';
import { DOME_SECTIONS } from '../../core/dome/fields';

/**
 * A paper beside its transparency report, joined by a DOI. The report shows the four DOME sections
 * and one tick for each of the 21 fields. The words around it say the same, so it is hidden from
 * screen readers. The paper stands above the report on small screens.
 */
@Component({
  selector: 'app-report-drawing',
  template: `
    <div class="drawing" aria-hidden="true">
      <svg class="paper" viewBox="14 0 207 300" focusable="false">
        <g class="line">
          <path class="sheet" d="M16 8h156l48 48v236H16z" />
          <path d="M172 8v48h48" />
          <path class="thick" d="M38 84h150M38 98h96" />
          <path class="thin" d="M38 116h62M38 144h70M38 158h70M38 172h70M38 186h70M38 200h54M128 144h70M128 158h70M128 172h44M128 262h70M128 276h50M38 234h70M38 248h70M38 262h70M38 276h40" />
          <path d="M38 220h40" />
          <path d="M128 190h70v56h-70z" />
          <path d="M140 206l22 12 24-14M140 230l22-12 24 16M140 206v24M186 204v30" />
        </g>
        <text class="title" x="34" y="44">Main publication</text>
        <g class="dot">
          <circle cx="140" cy="206" r="3" />
          <circle cx="140" cy="230" r="3" />
          <circle cx="186" cy="204" r="3" />
          <circle cx="186" cy="234" r="3" />
        </g>
        <circle class="hot" cx="162" cy="218" r="4.5" />
      </svg>

      <svg class="join is-wide" viewBox="0 0 140 300" focusable="false">
        <path class="line" d="M0 150h140" />
        <circle class="hot" cx="4" cy="150" r="5" />
        <circle class="hot" cx="136" cy="150" r="5" />
        <rect class="chip" x="32" y="129" width="76" height="42" rx="8" />
        <g class="line" transform="translate(51 150) rotate(-45)">
          <rect x="-11" y="-4.5" width="13" height="9" rx="4.500" />
          <rect x="-2" y="-4.5" width="13" height="9" rx="4.500" />
        </g>
        <text class="name" x="68" y="156">DOI</text>
      </svg>
      <svg class="join is-tall" viewBox="0 0 120 92" focusable="false">
        <path class="line" d="M60 0v92" />
        <circle class="hot" cx="60" cy="4" r="5" />
        <circle class="hot" cx="60" cy="88" r="5" />
        <rect class="chip" x="22" y="25" width="76" height="42" rx="8" />
        <g class="line" transform="translate(41 46) rotate(-45)">
          <rect x="-11" y="-4.5" width="13" height="9" rx="4.500" />
          <rect x="-2" y="-4.5" width="13" height="9" rx="4.500" />
        </g>
        <text class="name" x="58" y="52">DOI</text>
      </svg>

      <svg class="report" viewBox="4 0 292 300" focusable="false">
        <rect class="sheet" x="5" y="8" width="290" height="284" rx="8" />
        <path class="head" d="M5 60V16a8 8 0 0 1 8-8h274a8 8 0 0 1 8 8v44z" />
        <path class="rule" d="M5 61h290" />
        <text class="on-navy" x="22" y="41">DOME transparency report</text>
        @for (row of rows; track row.letter) {
          <g [attr.transform]="'translate(0 ' + row.y + ')'">
            @if (!$first) {
              <path class="divide" d="M22 -7h256" />
            }
            <rect class="tile" x="22" y="3" width="38" height="38" rx="7" />
            <text class="letter" x="41" y="29">{{ row.letter }}</text>
            <text class="name" x="76" y="17">{{ row.label }}</text>
            @for (x of row.ticks; track x) {
              <path class="tick" [attr.d]="'M' + x + ' 32l4.500 4.500 8-9.500'" />
            }
          </g>
        }
      </svg>
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .drawing {
      display: flex;
      align-items: center;
      justify-content: center;
    }
    svg {
      display: block;
      flex: 0 1 auto;
      min-width: 0;
    }
    /* The three parts keep one scale, so the joining line meets both sheets. */
    .paper {
      flex: 207 1 0;
      max-width: 228px;
    }
    .join {
      position: relative;
      overflow: visible;
    }
    .join.is-wide {
      flex: 140 1 0;
      max-width: 154px;
      margin-inline: -3px;
    }
    .report {
      flex: 292 1 0;
      max-width: 321px;
    }
    .join.is-tall {
      display: none;
      width: 120px;
    }
    @media (max-width: 575px) {
      .drawing {
        flex-direction: column;
      }
      .paper {
        flex: none;
        width: min(190px, 70%);
      }
      .report {
        flex: none;
        width: min(300px, 100%);
      }
      .join.is-wide {
        display: none;
      }
      .join.is-tall {
        display: block;
        margin-block: -6px;
      }
    }
    .line {
      fill: none;
      stroke: var(--dome-navy);
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .thick {
      stroke-width: 5;
    }
    .thin {
      opacity: 0.45;
    }
    .sheet {
      fill: var(--dome-surface);
      stroke: var(--dome-navy);
      stroke-width: 1.6;
    }
    .dot {
      fill: var(--dome-navy);
    }
    .hot,
    .tile {
      fill: var(--dome-orange);
    }
    .chip {
      fill: var(--dome-surface);
      stroke: var(--dome-orange);
      stroke-width: 2.5;
    }
    .head {
      fill: var(--dome-navy);
    }
    .rule {
      stroke: var(--dome-orange);
      stroke-width: 3;
    }
    .divide {
      stroke: var(--dome-border);
    }
    .tick {
      fill: none;
      stroke: var(--dome-navy);
      stroke-width: 2.2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    text {
      fill: var(--dome-navy);
      font-size: 16px;
      font-weight: 700;
    }
    .on-navy {
      fill: var(--dome-surface);
      font-size: 18px;
    }
    .letter {
      fill: var(--dome-navy-deep);
      font-size: 22px;
      text-anchor: middle;
    }
  `,
})
export class ReportDrawing {
  protected readonly rows = DOME_SECTIONS.map((section, i) => ({
    letter: section.letter,
    label: section.label,
    y: 74 + i * 55,
    ticks: section.fields.map((_, t) => 76 + t * 24),
  }));
}
