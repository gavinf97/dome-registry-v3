import { Component, computed, input } from '@angular/core';
import { wordDiff } from '../core/dome/word-diff';

/** Before and after, with the changed words marked by line and by a word for screen readers. */
@Component({
  selector: 'app-diff-text',
  template: `
    <div class="compare-grid">
      <div>
        <p class="side">{{ beforeLabel() }}</p>
        <div class="diff">
          @for (part of parts(); track $index) {
            @if (part.kind === 'removed') {
              <del><span class="visually-hidden">removed: </span>{{ part.text }}</del>
            } @else if (part.kind === 'same') {
              <span>{{ part.text }}</span>
            }
          }
          @if (!before().trim()) {
            <span class="muted">No answer given.</span>
          }
        </div>
      </div>
      <div>
        <p class="side">{{ afterLabel() }}</p>
        <div class="diff">
          @for (part of parts(); track $index) {
            @if (part.kind === 'added') {
              <ins><span class="visually-hidden">added: </span>{{ part.text }}</ins>
            } @else if (part.kind === 'same') {
              <span>{{ part.text }}</span>
            }
          }
          @if (!after().trim()) {
            <span class="muted">No answer given.</span>
          }
        </div>
      </div>
    </div>
  `,
})
export class DiffText {
  readonly before = input.required<string>();
  readonly after = input.required<string>();
  readonly beforeLabel = input('Before');
  readonly afterLabel = input('After');
  protected readonly parts = computed(() => wordDiff(this.before(), this.after()));
}
