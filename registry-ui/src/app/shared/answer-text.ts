import { Component, computed, input } from '@angular/core';
import { linkify } from '../core/dome/linkify';

/** An answer as plain text with its links made clickable. Never rendered as HTML. */
@Component({
  selector: 'app-answer-text',
  template: `
    @if (text().trim()) {
      @for (part of parts(); track $index) {
        @if (part.href) {
          <a [href]="part.href" rel="noopener nofollow ugc">{{ part.text }}</a>
        } @else {
          <span>{{ part.text }}</span>
        }
      }
    } @else {
      <span class="muted">{{ emptyText() }}</span>
    }
  `,
  styles: `
    :host {
      display: block;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
  `,
})
export class AnswerText {
  readonly text = input.required<string>();
  readonly emptyText = input('No answer given.');
  protected readonly parts = computed(() => linkify(this.text().trim()));
}
