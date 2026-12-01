import { Component, computed, input } from '@angular/core';
import { stateLabel } from '../core/dome/labels';

/** The state of an entry in a word. Colour only supports the word. */
@Component({
  selector: 'app-state-tag',
  template: `<span class="state" [class]="label().tone"
    ><i class="icon icon-common" [class]="'icon-' + label().icon" aria-hidden="true"></i> {{ label().text }}</span
  >`,
})
export class StateTag {
  readonly state = input.required<string>();
  protected readonly label = computed(() => stateLabel(this.state()));
}
