import { Component, computed, input } from '@angular/core';

/** Where the person is in the submission. The manual route skips the two Copilot steps. */
@Component({
  selector: 'app-steps',
  template: `
    <nav aria-label="Steps">
      <ol>
        @for (step of steps(); track step; let i = $index) {
          <li [class.is-done]="i < index()" [attr.aria-current]="i === index() ? 'step' : null">
            <span class="number" aria-hidden="true">
              @if (i < index()) {
                <i class="icon icon-common icon-check"></i>
              } @else {
                {{ i + 1 }}
              }
            </span>
            <span>{{ step }}</span>
            @if (i < index()) {
              <span class="visually-hidden">done</span>
            }
          </li>
        }
      </ol>
    </nav>
  `,
  styles: `
    ol {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-5);
      margin: 0 0 var(--space-6);
      padding: 0 0 var(--space-4);
      border-bottom: 3px solid var(--dome-navy);
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      color: var(--dome-muted);
    }
    li[aria-current] {
      color: var(--dome-navy);
      font-weight: 700;
    }
    li.is-done {
      color: var(--dome-navy);
    }
    .number {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border: 2px solid var(--dome-muted);
      border-radius: 50%;
      font-size: var(--text-sm);
      font-weight: 700;
    }
    .is-done .number {
      border-color: var(--dome-navy);
    }
    li[aria-current] .number {
      border-color: var(--dome-navy);
      background: var(--dome-navy);
      color: var(--dome-surface);
    }
  `,
})
export class Steps {
  readonly current = input.required<'paper' | 'model' | 'draft' | 'check' | 'send'>();
  readonly manual = input(false);
  private readonly keys = computed(() =>
    this.manual() ? ['paper', 'check', 'send'] : ['paper', 'model', 'draft', 'check', 'send'],
  );
  protected readonly steps = computed(() =>
    this.manual()
      ? ['Paper', 'Answers', 'Review']
      : ['Paper', 'Model', 'Draft', 'Check', 'Review'],
  );
  protected readonly index = computed(() => this.keys().indexOf(this.current()));
}
