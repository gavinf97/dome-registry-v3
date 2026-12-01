import { Component, computed, input } from '@angular/core';
import { CopilotMark } from '../../shared/copilot-mark';

/**
 * Where the person is in the submission, and who does each step. The manual route has no step of
 * DOME Copilot.
 */
@Component({
  selector: 'app-steps',
  imports: [CopilotMark],
  template: `
    <nav aria-label="Steps">
      <ol>
        @for (step of steps(); track step.label; let i = $index) {
          <li [class.is-done]="i < index()" [attr.aria-current]="i === index() ? 'step' : null">
            <span class="number" aria-hidden="true">
              @if (i < index()) {
                <i class="icon icon-common icon-check"></i>
              } @else {
                {{ i + 1 }}
              }
            </span>
            <span>
              <span class="label">{{ step.label }}</span>
              @if (i < index()) {
                <span class="visually-hidden">, done</span>
              }
              @if (step.who) {
                <span class="who">
                  <span class="visually-hidden">, done by </span>
                  @if (step.who === 'DOME Copilot') {
                    <app-copilot-mark [size]="18" />
                  }
                  {{ step.who }}
                </span>
              }
            </span>
          </li>
        }
      </ol>
    </nav>
  `,
  styles: `
    ol {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
      gap: var(--space-2);
      margin: 0 0 var(--space-5);
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-2) var(--space-3);
      border: 1px solid var(--dome-border);
      border-bottom: 4px solid var(--dome-border);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
      color: var(--dome-muted);
    }
    @media (max-width: 991px) {
      .who app-copilot-mark {
        display: none;
      }
    }
    @media (max-width: 575px) {
      ol {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .label {
        font-size: var(--text-sm);
      }
      .who {
        display: none !important;
      }
    }
    li.is-done {
      border-bottom-color: var(--dome-navy);
    }
    li[aria-current] {
      border-bottom-color: var(--dome-orange);
      background: var(--dome-pale-tint);
    }
    li[aria-current] .label {
      color: var(--dome-navy);
      font-weight: 700;
    }
    .label {
      display: block;
      line-height: 1.3;
    }
    .who {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      color: var(--dome-ink);
      font-size: var(--text-sm);
      line-height: 1.3;
      white-space: nowrap;
    }
    li.is-done {
      color: var(--dome-navy);
    }
    .number {
      display: inline-flex;
      flex: none;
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
  readonly current = input.required<'setup' | 'draft' | 'check' | 'send'>();
  readonly manual = input(false);
  protected readonly steps = computed<{ key: string; label: string; who?: string }[]>(() =>
    this.manual()
      ? [
          { key: 'setup', label: 'Paper' },
          { key: 'check', label: 'Answers' },
          { key: 'send', label: 'Send for review' },
        ]
      : [
          { key: 'setup', label: 'Paper and model', who: 'You' },
          { key: 'draft', label: 'Draft', who: 'DOME Copilot' },
          { key: 'check', label: 'Check', who: 'You' },
          { key: 'send', label: 'Send for review', who: 'You' },
        ],
  );
  protected readonly index = computed(() => this.steps().findIndex((s) => s.key === this.current()));
}
