import { Component, input, output } from '@angular/core';
import { plural } from '../core/dome/labels';

/** Offers answers that Copilot drafted while the page was closed. */
@Component({
  selector: 'app-kept-answers',
  template: `
    <section class="notice" aria-label="Answers from Copilot">
      <p>
        <strong>Copilot drafted {{ plural(count(), 'answer') }} that {{ count() === 1 ? 'is' : 'are' }} not in this entry yet.</strong>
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
    </section>
  `,
})
export class KeptAnswers {
  readonly count = input.required<number>();
  readonly busy = input(false);
  readonly problem = input('');
  readonly add = output<void>();
  readonly later = output<void>();
  protected readonly plural = plural;
}
