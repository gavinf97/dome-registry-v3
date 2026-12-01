import { Component, input, viewChild } from '@angular/core';
import { CopilotOptions } from '../core/api/types';
import { CopilotMark } from './copilot-mark';
import { Dialog } from './dialog';

/** Opens the explanation of DOME Copilot. */
@Component({
  selector: 'app-about-copilot',
  imports: [CopilotMark, Dialog],
  template: `
    <button type="button" class="open" aria-haspopup="dialog" (click)="dialog().open()">
      <app-copilot-mark [size]="32" />
      <span>About DOME Copilot</span>
      <i class="icon icon-common icon-angle-right" aria-hidden="true"></i>
    </button>
    <app-dialog heading="About DOME Copilot">
      <p>DOME Copilot builds on the open dome-copilot project by IFCA, under the Apache 2.0 licence.</p>
      <p>
        Results can differ from the standalone service, which uses another model.
        @if (options(); as o) {
          @if (o.default.model) {
            The default here is {{ o.default.model }}, run by {{ o.default.provider }} in {{ o.default.country }}.
          } @else {
            The default here is run by {{ o.default.provider }} in {{ o.default.country }}.
          }
        } @else {
          The model is named before each run.
        }
      </p>
      <ul>
        <li><a href="https://github.com/IFCA-Advanced-Computing/dome-copilot" target="_blank" rel="noopener">Source of dome-copilot on GitHub <i class="icon icon-common icon-external-link-alt new-tab" aria-hidden="true"></i><span class="visually-hidden"> (opens in a new tab)</span></a></li>
        <li><a href="https://dome-copilot.ifca.es/" target="_blank" rel="noopener">Standalone DOME Copilot <i class="icon icon-common icon-external-link-alt new-tab" aria-hidden="true"></i><span class="visually-hidden"> (opens in a new tab)</span></a></li>
        <li><a href="https://doi.org/10.64898/2026.04.16.718888" target="_blank" rel="noopener">Preprint on bioRxiv, 2026 <i class="icon icon-common icon-external-link-alt new-tab" aria-hidden="true"></i><span class="visually-hidden"> (opens in a new tab)</span></a></li>
      </ul>
    </app-dialog>
  `,
  styles: `
    .open {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      width: 100%;
      min-height: 56px;
      padding: var(--space-3) var(--space-5);
      border: 1px solid var(--dome-navy);
      border-left: 6px solid var(--dome-orange);
      border-radius: var(--radius-card);
      background: var(--dome-pale-tint);
      color: var(--dome-navy);
      font: inherit;
      font-weight: 700;
      text-align: left;
      cursor: pointer;
    }
    .open span {
      flex: 1;
    }
    .open:hover span {
      text-decoration: underline;
      text-decoration-color: var(--dome-orange);
      text-decoration-thickness: 2px;
      text-underline-offset: 4px;
    }
    ul {
      margin: 0;
      padding-left: 1.2em;
    }
  `,
})
export class AboutCopilot {
  readonly options = input<CopilotOptions>();
  protected readonly dialog = viewChild.required(Dialog);
}
