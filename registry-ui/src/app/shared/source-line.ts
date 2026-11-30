import { Component, computed, input } from '@angular/core';
import { Answer } from '../core/api/types';
import { sourceLabel } from '../core/dome/labels';
import { CopilotMark } from './copilot-mark';

/** Where an answer came from. Answers from DOME Copilot carry its mark. */
@Component({
  selector: 'app-source-line',
  imports: [CopilotMark],
  template: `
    @if (answer()?.source === 'copilot') {
      <app-copilot-mark [size]="22" />&ngsp;
    }
    {{ text() }}
  `,
})
export class SourceLine {
  readonly answer = input<Answer | undefined>();
  /** Words to use in place of the full line. */
  readonly label = input('');
  protected readonly text = computed(() => this.label() || (this.answer() ? `${sourceLabel(this.answer())}.` : ''));
}
