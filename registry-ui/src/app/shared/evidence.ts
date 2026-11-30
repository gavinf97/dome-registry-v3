import { Component, booleanAttribute, computed, input } from '@angular/core';
import { Answer } from '../core/api/types';
import { isDrafted } from '../core/dome/labels';

/** The sentence from the paper behind a drafted answer, and where it is. */
@Component({
  selector: 'app-evidence',
  template: `
    @if (answer(); as a) {
      @if (a.quote) {
        <figure class="evidence">
          <blockquote>"{{ a.quote }}"</blockquote>
          <figcaption>
            From the paper{{ a.page ? ', page ' + a.page : '' }}.
            @if (a.quoteVerified === false) {
              The wording was not found in the text we read from the paper. Check it.
            }
          </figcaption>
        </figure>
      } @else if (drafted()) {
        <p class="evidence">
          DOME Copilot found no sentence in the paper that supports this answer.
          {{ accepting() ? 'Check it before you accept it.' : '' }}
        </p>
      }
    }
  `,
})
export class Evidence {
  readonly answer = input<Answer | undefined>();
  /** True where the reader is about to accept the answer. */
  readonly accepting = input(false, { transform: booleanAttribute });
  protected readonly drafted = computed(() => isDrafted(this.answer()));
}
