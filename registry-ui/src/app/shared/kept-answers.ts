import { Component, input, output } from '@angular/core';
import { plural } from '../core/dome/labels';
import { CopilotCard } from './copilot-card';

/** Offers answers that DOME Copilot drafted while the page was closed. */
@Component({
  selector: 'app-kept-answers',
  imports: [CopilotCard],
  template: `
    <app-copilot-card label="Answers from DOME Copilot">
      <p>
        <strong>DOME Copilot drafted {{ plural(count(), noun()) }} that {{ count() === 1 ? 'is' : 'are' }} not in this entry yet.</strong>
        They fill empty fields only, and you check each one before it counts.
      </p>
      @if (problem()) {
        <p class="field-error" role="alert">{{ problem() }}</p>
      }
      <p class="button-row">
        <button type="button" class="button button-small button-primary" [disabled]="busy()" (click)="add.emit()">
          {{ busy() ? 'Adding' : 'Add them' }}
        </button>
        <button type="button" class="button button-small" [disabled]="busy()" (click)="later.emit()">Not now</button>
      </p>
    </app-copilot-card>
  `,
})
export class KeptAnswers {
  readonly count = input.required<number>();
  readonly noun = input('answer');
  readonly busy = input(false);
  readonly problem = input('');
  readonly add = output<void>();
  readonly later = output<void>();
  protected readonly plural = plural;
}
