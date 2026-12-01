import { Component, booleanAttribute, computed, input } from '@angular/core';
import { stateLabel } from '../core/dome/labels';

/** The state of an entry in a word. Colour only supports the word. */
@Component({
  selector: 'app-state-tag',
  template: `<span class="state" [class]="label().tone" [class.is-solid]="solid()"
    ><i class="icon icon-common" [class]="'icon-' + label().icon" aria-hidden="true"></i> {{ label().text }}</span
  >`,
  styles: `
    .state {
      --tone: var(--dome-muted);

      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      padding: 3px var(--space-3);
      border: 2px solid var(--tone);
      background: color-mix(in srgb, var(--tone) 8%, var(--dome-surface));
      color: var(--tone);
      font-size: var(--text-sm);
    }
    .is-caution {
      --tone: var(--dome-caution);
    }
    .is-positive {
      --tone: var(--dome-positive);
    }
    .is-danger {
      --tone: var(--dome-danger);
    }
    .is-navy {
      --tone: var(--dome-navy);
    }
    .is-solid {
      background: var(--dome-surface);
    }
  `,
})
export class StateTag {
  readonly state = input.required<string>();
  /** On navy. */
  readonly solid = input(false, { transform: booleanAttribute });
  protected readonly label = computed(() => stateLabel(this.state()));
}
