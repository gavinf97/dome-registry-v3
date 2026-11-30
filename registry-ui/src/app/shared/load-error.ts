import { Component, computed, input, output } from '@angular/core';
import { errorMessage } from '../core/api/api-error';

/** Says what happened and offers to try again. The words come from the API when it gives them. */
@Component({
  selector: 'app-load-error',
  template: `
    <div class="notice is-danger" role="alert">
      <p>{{ message() }}</p>
      <p><button type="button" class="button button-small" (click)="retry.emit()">Try again</button></p>
    </div>
  `,
})
export class LoadError {
  readonly error = input.required<unknown>();
  readonly retry = output<void>();
  protected readonly message = computed(() => errorMessage(this.error()));
}
