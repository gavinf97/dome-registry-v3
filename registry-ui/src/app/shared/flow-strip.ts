import { Component, input } from '@angular/core';

export interface FlowStep {
  title: string;
  text: string;
  /** One of the line drawings below. */
  mark: 'paper' | 'copilot' | 'review' | 'publish';
}

/**
 * The "How They Fit Together" strip from the Ecosystem page: a line drawing, a bold name and one
 * sentence, with orange arrows between. The drawings use the same 80 unit grid, thin navy lines
 * and orange points as the family marks.
 */
@Component({
  selector: 'app-flow-strip',
  template: `
    <ol class="flow">
      @for (step of steps(); track step.title; let last = $last) {
        <li class="step">
          <svg viewBox="0 0 80 80" width="60" height="60" aria-hidden="true" focusable="false">
            @switch (step.mark) {
              @case ('paper') {
                <g class="line">
                  <path d="M22 12h26l12 12v44H22z" />
                  <path d="M48 12v12h12" />
                  <path d="M31 36h20M31 46h20M31 56h12" />
                </g>
                <circle class="hot" cx="31" cy="36" r="2.6" />
                <circle class="dot" cx="51" cy="46" r="1.8" />
                <circle class="dot" cx="43" cy="56" r="1.8" />
              }
              @case ('copilot') {
                <g class="line">
                  <path d="M36 21 Q40.6 39.4 59 44 Q40.6 48.6 36 67 Q31.4 48.6 13 44 Q31.4 39.4 36 21 Z" />
                  <path d="M61 10 Q62.76 16.24 69 18 Q62.76 19.76 61 26 Q59.24 19.76 53 18 Q59.24 16.24 61 10 Z" />
                  <path d="M36 44 61 18M36 21v46M13 44h46" />
                </g>
                <circle class="dot" cx="36" cy="21" r="2" />
                <circle class="dot" cx="59" cy="44" r="2" />
                <circle class="dot" cx="36" cy="67" r="2" />
                <circle class="dot" cx="13" cy="44" r="2" />
                <circle class="hot" cx="36" cy="44" r="3" />
                <circle class="hot" cx="61" cy="18" r="2.25" />
              }
              @case ('review') {
                <g class="line">
                  <circle cx="34" cy="34" r="20" />
                  <path d="M48.500 48.500 66 66" />
                  <path d="M25 34l7 7 12-14" />
                </g>
                <circle class="hot" cx="32" cy="41" r="2.6" />
                <circle class="dot" cx="25" cy="34" r="1.8" />
                <circle class="dot" cx="44" cy="27" r="1.8" />
                <circle class="dot" cx="66" cy="66" r="2.2" />
              }
              @case ('publish') {
                <g class="line">
                  <circle cx="40" cy="40" r="26" />
                  <path d="M40 14v52M14 40h52M22 22c10 9 26 9 36 0M22 58c10-9 26-9 36 0" />
                </g>
                <circle class="hot" cx="40" cy="40" r="2.8" />
                <circle class="dot" cx="40" cy="14" r="2" />
                <circle class="dot" cx="40" cy="66" r="2" />
                <circle class="dot" cx="14" cy="40" r="2" />
                <circle class="dot" cx="66" cy="40" r="2" />
              }
            }
          </svg>
          <h3>{{ step.title }}</h3>
          <p>{{ step.text }}</p>
        </li>
        @if (!last) {
          <li class="arrow" aria-hidden="true">
            <i class="icon icon-common icon-arrow-right"></i>
          </li>
        }
      }
    </ol>
  `,
  styles: `
    .flow {
      display: flex;
      align-items: flex-start;
      justify-content: center;
      gap: var(--space-2);
      max-width: 1000px;
      margin: 0 auto;
      padding: 0;
      list-style: none;
    }
    .step {
      flex: 1 1 0;
      max-width: 220px;
      text-align: center;
    }
    h3 {
      margin: var(--space-2) 0 var(--space-1);
      font-size: var(--text-md);
    }
    p {
      margin: 0;
      color: var(--dome-muted);
    }
    .arrow {
      margin-top: 18px;
      color: var(--dome-orange);
      font-size: 1.25rem;
    }
    .line {
      fill: none;
      stroke: var(--dome-navy);
      stroke-width: 1.2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .dot {
      fill: var(--dome-navy);
    }
    .hot {
      fill: var(--dome-orange);
    }
    @media (max-width: 767px) {
      .flow {
        flex-direction: column;
        align-items: center;
        gap: var(--space-3);
      }
      .step {
        max-width: 22rem;
      }
      .arrow {
        margin: 0;
        transform: rotate(90deg);
      }
    }
  `,
})
export class FlowStrip {
  readonly steps = input.required<readonly FlowStep[]>();
}
