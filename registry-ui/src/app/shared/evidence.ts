import { Component, booleanAttribute, computed, input } from '@angular/core';
import { Answer } from '../core/api/types';
import { isDrafted, modelName } from '../core/dome/labels';

/** The sentence from the paper behind a drafted answer, and where it is. */
@Component({
  selector: 'app-evidence',
  template: `
    @if (answer(); as a) {
      @if (a.quote) {
        <figure class="evidence">
          <blockquote>"{{ a.quote }}"</blockquote>
          <figcaption>
            From the paper{{ a.page ? ', page ' + a.page : '' }}@if (a.quoteVerified === false) {, but we could not find this wording so please check it}
            @if (model(a); as name) {
              <span class="model">Model: {{ name }}</span>
            }
          </figcaption>
        </figure>
      } @else if (drafted()) {
        <p class="evidence">
          DOME Copilot found no sentence in the paper to support this answer{{ accepting() ? ', so check it before you accept it' : '' }}
          @if (model(a); as name) {
            <span class="model">Model: {{ name }}</span>
          }
        </p>
      }
    }
  `,
  styles: `
    .model {
      display: block;
      color: var(--dome-muted);
      overflow-wrap: anywhere;
    }
  `,
})
export class Evidence {
  readonly answer = input<Answer | undefined>();
  /** True where the reader is about to accept the answer. */
  readonly accepting = input(false, { transform: booleanAttribute });
  /** Only for a model the person chose. The model of the Registry is named once for the entry. */
  protected readonly model = (a: Answer): string => (a.host ? modelName(a) : '');
  protected readonly drafted = computed(() => isDrafted(this.answer()));
}
