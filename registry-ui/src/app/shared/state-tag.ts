import { Component, computed, input } from '@angular/core';
import { stateLabel } from '../core/dome/labels';

/** The state of an entry in a word. Colour only supports the word. */
@Component({
  selector: 'app-state-tag',
  template: `<span class="state" [class]="label().tone">{{ label().text }}</span>`,
})
export class StateTag {
  readonly state = input.required<string>();
  protected readonly label = computed(() => stateLabel(this.state()));
}
