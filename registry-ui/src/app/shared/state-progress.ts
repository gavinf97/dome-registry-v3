import { Component, computed, input } from '@angular/core';
import { stateLabel } from '../core/dome/labels';

interface Stage {
  id: string;
  text: string;
  icon: string;
  tone: string;
  state: 'done' | 'now' | 'later';
}

/** Draft, awaiting review, released. A declined or removed entry ends there. */
@Component({
  selector: 'app-state-progress',
  template: `
    <ol aria-label="Progress">
      @for (s of stages(); track s.id) {
        <li [class]="s.state + ' ' + s.tone" [attr.aria-current]="s.state === 'now' ? 'step' : null">
          <span class="dot" aria-hidden="true"
            ><i class="icon icon-common" [class]="'icon-' + (s.state === 'done' ? 'check' : s.icon)"></i
          ></span>
          <span class="text">{{ s.text }}@if (s.state === 'done') {<span class="visually-hidden">, done</span>}</span>
        </li>
      }
    </ol>
  `,
  styles: `
    ol {
      display: flex;
      max-width: 26rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      --tone: var(--dome-muted);

      position: relative;
      flex: 1;
      min-width: 0;
      color: var(--dome-muted);
      font-size: var(--text-xs);
      line-height: 1.25;
      text-align: center;
    }
    li.is-caution {
      --tone: var(--dome-caution);
    }
    li.is-positive {
      --tone: var(--dome-positive);
    }
    li.is-danger {
      --tone: var(--dome-danger);
    }
    /* The line to the stage before. */
    li + li::before {
      position: absolute;
      top: 12px;
      right: calc(50% + 13px);
      left: calc(-50% + 13px);
      height: 2px;
      background: var(--dome-border);
      content: '';
    }
    li.done + li::before {
      background: var(--dome-navy);
    }
    .dot {
      position: relative;
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      margin: 0 auto 2px;
      border: 2px solid var(--dome-border);
      border-radius: 50%;
      background: var(--dome-surface);
      font-size: 0.7rem;
    }
    .done .dot {
      border-color: var(--dome-navy);
      color: var(--dome-navy);
    }
    .now .dot {
      border-color: var(--tone);
      background: var(--tone);
      color: var(--dome-surface);
    }
    .now {
      color: var(--tone);
      font-weight: 700;
    }
    .later .dot .icon {
      visibility: hidden;
    }
  `,
})
export class StateProgress {
  readonly state = input.required<string>();
  protected readonly stages = computed<Stage[]>(() => {
    const now = this.state();
    const last = now === 'rejected' || now === 'removed' ? now : 'published';
    const ids = now === 'removed' ? ['draft', 'submitted', 'published', last] : ['draft', 'submitted', last];
    const at = ids.indexOf(now);
    return ids.map((id, i) => {
      const { text, icon, tone } = stateLabel(id);
      return { id, text, icon, tone, state: i < at ? 'done' : i === at ? 'now' : 'later' };
    });
  });
}
