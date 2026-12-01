import { Component, ElementRef, inject, input, model, viewChildren } from '@angular/core';

export interface Tab {
  id: string;
  label: string;
  count?: number;
  icon?: string;
}

/** Tab buttons. Arrow keys, Home and End move between them. The page shows the panels. */
@Component({
  selector: 'app-tabs',
  template: `
    <div role="tablist" [attr.aria-label]="label()" class="tabs" [class.is-bar]="bar()">
      @for (tab of tabs(); track tab.id; let i = $index) {
        <button
          #button
          type="button"
          role="tab"
          [id]="'tab-' + tab.id"
          [attr.aria-selected]="tab.id === active()"
          [attr.aria-controls]="'panel-' + tab.id"
          [attr.tabindex]="tab.id === active() ? 0 : -1"
          (click)="active.set(tab.id)"
          (keydown)="move($event, i)"
        >
          @if (tab.icon) {
            <i class="icon icon-common icon-{{ tab.icon }}" aria-hidden="true"></i>
          }
          {{ tab.label }}
          @if (tab.count !== undefined) {
            <span class="count">({{ tab.count }})</span>
          }
        </button>
      }
    </div>
  `,
  styles: `
    .tabs {
      display: flex;
      flex-wrap: wrap;
      margin-bottom: var(--space-5);
      border-bottom: 1px solid var(--dome-border);
    }
    button {
      min-height: 44px;
      margin-bottom: -1px;
      padding: var(--space-2) var(--space-4);
      border: 0;
      border-bottom: 3px solid transparent;
      background: none;
      color: var(--dome-muted);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    button:hover {
      color: var(--dome-navy);
    }
    button[aria-selected='true'] {
      border-bottom-color: var(--dome-orange);
      color: var(--dome-navy);
    }
    /* The navy bar of the News pages on dome-ml.org, OSAI and the Observatory. */
    .is-bar {
      --dome-focus: var(--dome-surface);

      flex-wrap: nowrap;
      overflow: hidden;
      border: 0;
      border-radius: var(--radius-card);
      background: var(--dome-navy);
    }
    .is-bar button {
      flex: 1;
      min-height: 56px;
      margin: 0;
      border: 0;
      color: var(--dome-surface);
      outline-offset: -5px;
    }
    .is-bar button:hover {
      background: var(--dome-navy-deep);
    }
    .is-bar button[aria-selected='true'] {
      --dome-focus: var(--dome-navy-deep);

      background: var(--dome-orange);
      color: var(--dome-navy-deep);
    }
    .icon {
      margin-right: var(--space-1);
    }
    .count {
      font-weight: 400;
    }
  `,
})
export class Tabs {
  readonly tabs = input.required<readonly Tab[]>();
  readonly label = input.required<string>();
  readonly active = model.required<string>();
  /** One full-width bar, for the two halves of a whole page. */
  readonly bar = input(false);
  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('button');
  protected readonly host = inject(ElementRef);

  protected move(event: KeyboardEvent, index: number): void {
    const last = this.tabs().length - 1;
    const next =
      event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : -1;
    if (next < 0) return;
    event.preventDefault();
    this.active.set(this.tabs()[next].id);
    this.buttons()[next].nativeElement.focus();
  }
}
