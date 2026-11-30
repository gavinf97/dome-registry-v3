import { Component, input } from '@angular/core';

@Component({
  selector: 'app-loading',
  template: `
    <div role="status">
      <span class="visually-hidden">{{ label() }}</span>
      @for (row of rows(); track $index) {
        <div aria-hidden="true">
          <div class="skeleton is-short"></div>
          <div class="skeleton is-wide"></div>
        </div>
      }
    </div>
  `,
})
export class Loading {
  readonly label = input('Loading');
  readonly count = input(3);
  protected readonly rows = () => Array.from({ length: this.count() });
}
