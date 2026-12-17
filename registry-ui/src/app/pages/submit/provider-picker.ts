import { Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';

export interface ProviderOption {
  id: string;
  label: string;
  /** Shown before "More providers" is opened. */
  main?: boolean;
}

/** The choice that asks for an address. */
export const OTHER = 'other';

/**
 * The list of providers with their logos, as in DOME Copilot. One click opens it, and it stays open
 * until a choice, Escape or a click outside it. The main providers are shown, and "More providers"
 * opens the others.
 */
@Component({
  selector: 'app-provider-picker',
  host: {
    '(document:click)': 'outside($event)',
    '(keydown.escape)': 'escape($event)',
  },
  template: `
    <button
      #button
      type="button"
      id="own-provider"
      class="input chosen"
      aria-haspopup="true"
      aria-controls="provider-options"
      [attr.aria-expanded]="open()"
      aria-labelledby="provider-label own-provider"
      aria-describedby="provider-help provider-problem"
      (click)="toggle()"
    >
      @if (chosen(); as p) {
        <span class="logo" aria-hidden="true">
          @if (p.id === other) {
            <i class="icon icon-common icon-globe"></i>
          } @else {
            <img [src]="'assets/logos/providers/' + p.id + '.svg'" alt="" width="20" height="20" />
          }
        </span>
        <span>{{ p.label }}</span>
      } @else {
        Choose a provider
      }
    </button>
    <div id="provider-options" class="panel" [hidden]="!open()">
      <fieldset>
        <legend class="visually-hidden">Provider</legend>
        @for (p of shown(); track p.id) {
          <label class="option">
            <input
              type="radio"
              name="provider"
              class="visually-hidden"
              [value]="p.id"
              [checked]="p.id === value()"
              (click)="clicked($event, p.id)"
              (keydown.enter)="choose(p.id, $event)"
              (keydown.space)="choose(p.id, $event)"
            />
            <span class="logo" aria-hidden="true">
              @if (p.id === other) {
                <i class="icon icon-common icon-globe"></i>
              } @else {
                <img [src]="'assets/logos/providers/' + p.id + '.svg'" alt="" width="20" height="20" />
              }
            </span>
            <span class="name">{{ p.label }}</span>
            @if (p.id === value()) {
              <i class="icon icon-common icon-check tick" aria-hidden="true"></i>
            }
          </label>
        }
      </fieldset>
      @if (rest().length) {
        <button type="button" class="more" [attr.aria-expanded]="more()" (click)="more.set(!more())">
          {{ more() ? 'Fewer providers' : 'More providers (' + rest().length + ')' }}
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
    }

    .chosen {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-height: 52px;
      padding-right: var(--space-5);
      text-align: left;
      cursor: pointer;

      &::after {
        flex: none;
        width: 8px;
        height: 8px;
        margin-left: auto;
        border: solid currentColor;
        border-width: 0 2px 2px 0;
        translate: 0 -2px;
        rotate: 45deg;
        content: '';
      }

      &[aria-expanded='true']::after {
        translate: 0 2px;
        rotate: 225deg;
      }
    }

    .panel {
      position: absolute;
      z-index: 10;
      top: calc(100% + 4px);
      right: 0;
      left: 0;
      max-height: 60vh;
      padding: var(--space-1);
      overflow-y: auto;
      border: 1px solid var(--dome-border);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
      box-shadow: 0 8px 24px rgb(0 0 0 / 18%);

      &[hidden] {
        display: none;
      }
    }

    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
    }

    .option {
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-height: 48px;
      margin: 0;
      padding: 0 var(--space-3);
      border-radius: var(--radius-control);
      color: var(--dome-ink);
      font-weight: 400;
      cursor: pointer;

      &:hover {
        background: var(--dome-navy-tint);
      }

      &:focus-within {
        outline: 2px solid var(--dome-navy);
        outline-offset: -2px;
      }

      &:has(input:checked) {
        background: var(--dome-pale-tint);
        font-weight: 700;
      }
    }

    .name {
      flex: 1;
    }

    .tick {
      color: var(--dome-positive);
    }

    .logo {
      display: inline-grid;
      flex: none;
      place-items: center;
      width: 32px;
      height: 32px;
      border: 1px solid var(--dome-border);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
      color: var(--dome-navy);
    }

    img {
      display: block;
      object-fit: contain;
    }

    .more {
      width: 100%;
      min-height: 48px;
      padding: 0 var(--space-3);
      border: 0;
      border-top: 1px solid var(--dome-border);
      background: none;
      color: var(--dome-navy);
      font: inherit;
      font-weight: 700;
      text-align: left;
      cursor: pointer;

      &:hover {
        background: var(--dome-navy-tint);
      }
    }
  `,
})
export class ProviderPicker {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');

  readonly providers = input.required<readonly ProviderOption[]>();
  readonly value = input('');
  readonly pick = output<string>();

  protected readonly other = OTHER;
  protected readonly open = signal(false);
  protected readonly more = signal(false);
  protected readonly chosen = computed(() => this.providers().find((p) => p.id === this.value()));
  /** Nothing is folded away when the list is short. */
  protected readonly rest = computed(() => {
    const rest = this.providers().filter((p) => !p.main);
    return rest.length > 2 ? rest : [];
  });
  protected readonly shown = computed(() => {
    const rest = this.rest();
    const main = this.providers().filter((p) => !rest.includes(p));
    return this.more() ? [...main, ...rest] : main;
  });

  protected toggle(): void {
    const open = !this.open();
    this.open.set(open);
    if (!open) return;
    this.more.set(this.rest().some((p) => p.id === this.value()));
    setTimeout(() => {
      const radios = this.host.nativeElement.querySelectorAll<HTMLInputElement>('input');
      // Arrow keys may have moved the mark before Escape, so the real choice is shown again.
      radios.forEach((radio) => (radio.checked = radio.value === this.value()));
      ([...radios].find((radio) => radio.checked) ?? radios[0])?.focus();
    });
  }

  /** Arrow keys also make a click, with no pointer behind it, and only move the mark. */
  protected clicked(event: MouseEvent, id: string): void {
    if (event.detail > 0) this.choose(id);
  }

  protected choose(id: string, event?: Event): void {
    event?.preventDefault();
    this.open.set(false);
    this.button().nativeElement.focus();
    if (id !== this.value()) this.pick.emit(id);
  }

  protected escape(event: Event): void {
    if (!this.open()) return;
    event.stopPropagation();
    this.open.set(false);
    this.button().nativeElement.focus();
  }

  protected outside(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
