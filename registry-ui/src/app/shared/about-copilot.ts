import { Component, input } from '@angular/core';
import { CopilotOptions } from '../core/api/types';
import { Fold } from './fold';

@Component({
  selector: 'app-about-copilot',
  imports: [Fold],
  template: `
    <app-fold title="About DOME Copilot" hint="Where it comes from and which model it uses">
      <p>
        This is the DOME Copilot of the DOME family. It is built on the prompts and questionnaire of the open
        dome-copilot project by IFCA, under the Apache 2.0 licence.
      </p>
      <p>
        The Registry runs its own integration with another default model, so results can differ from the
        standalone service.
        @if (options(); as o) {
          @if (o.default.model) {
            The default model here is {{ o.default.model }}, run by {{ o.default.provider }} in {{ o.default.country }}.
          } @else {
            The default model here is run by {{ o.default.provider }} in {{ o.default.country }}.
          }
        } @else {
          The page names the model before each run.
        }
      </p>
      <ul>
        <li><a href="https://github.com/IFCA-Advanced-Computing/dome-copilot">Source of dome-copilot on GitHub</a></li>
        <li><a href="https://dome-copilot.ifca.es/">Standalone DOME Copilot</a></li>
        <li><a href="https://doi.org/10.64898/2026.04.16.718888">Preprint on bioRxiv, 2026</a></li>
      </ul>
    </app-fold>
  `,
  styles: `
    :host {
      display: block;
      margin-top: var(--space-4);
    }

    p {
      max-width: var(--measure);
    }

    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-5);
      margin: 0;
      padding: 0;
      list-style: none;
    }
  `,
})
export class AboutCopilot {
  /** Left out for people who are signed out, because the API does not tell them the model. */
  readonly options = input<CopilotOptions>();
}
