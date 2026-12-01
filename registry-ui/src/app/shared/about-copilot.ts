import { Component, input } from '@angular/core';
import { CopilotOptions } from '../core/api/types';

@Component({
  selector: 'app-about-copilot',
  template: `
    <details>
      <summary>About DOME Copilot</summary>
      <p>
        DOME Copilot builds on the open dome-copilot project by IFCA, under the Apache 2.0 licence.
      </p>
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
        <li><a href="https://github.com/IFCA-Advanced-Computing/dome-copilot">Source of dome-copilot on GitHub</a></li>
        <li><a href="https://dome-copilot.ifca.es/">Standalone DOME Copilot</a></li>
        <li><a href="https://doi.org/10.64898/2026.04.16.718888">Preprint on bioRxiv, 2026</a></li>
      </ul>
    </details>
  `,
  styles: `
    summary {
      width: fit-content;
      margin-inline: auto;
      color: var(--dome-muted);
      font-size: var(--text-sm);
      text-decoration: underline;
      text-underline-offset: 3px;
      cursor: pointer;
      list-style: none;
    }

    summary::-webkit-details-marker {
      display: none;
    }

    summary:hover {
      color: var(--dome-navy);
    }

    p {
      max-width: var(--measure);
      margin: var(--space-3) auto 0;
    }

    ul {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--space-1) var(--space-5);
      margin: var(--space-3) 0 0;
      padding: 0;
      list-style: none;
    }
  `,
})
export class AboutCopilot {
  /** Left out for people who are signed out, because the API does not tell them the model. */
  readonly options = input<CopilotOptions>();
}
