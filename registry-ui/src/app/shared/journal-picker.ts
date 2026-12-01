import { Component, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { EntriesApi } from '../core/api/entries.api';
import { Journal } from '../core/api/types';
import { val } from '../core/dom';

/** Finds a journal in the fixed list. A combobox with a list box, driven by the keyboard. */
@Component({
  selector: 'app-journal-picker',
  template: `
    <div class="picker">
      <input
        class="input"
        role="combobox"
        autocomplete="off"
        aria-autocomplete="list"
        [id]="inputId()"
        [value]="query()"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="inputId() + '-list'"
        [attr.aria-activedescendant]="open() && index() >= 0 ? inputId() + '-' + index() : null"
        [attr.aria-describedby]="describedBy() || null"
        (input)="search(val($event))"
        (keydown)="key($event)"
        (blur)="hide()"
      />
      @if (open()) {
        <ul role="listbox" [id]="inputId() + '-list'" aria-label="Journals">
          @for (journal of results(); track journal.id; let i = $index) {
            <li
              role="option"
              [id]="inputId() + '-' + i"
              [attr.aria-selected]="i === index()"
              (mousedown)="pick(journal, $event)"
            >
              {{ journal.name }}
              @if (journal.issns.length) {
                <span class="muted small">ISSN {{ journal.issns[0] }}</span>
              }
            </li>
          } @empty {
            <li class="none" role="option" aria-selected="false" aria-disabled="true">No journal in the list matches.</li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    .picker {
      position: relative;
    }
    ul {
      position: absolute;
      z-index: 20;
      inset: calc(100% + 2px) 0 auto;
      max-height: 16rem;
      margin: 0;
      padding: 0;
      overflow-y: auto;
      border: 1px solid var(--dome-navy);
      border-radius: var(--radius-control);
      background: var(--dome-surface);
      list-style: none;
    }
    li {
      padding: var(--space-2) var(--space-3);
      cursor: pointer;
    }
    li[aria-selected='true'],
    li:hover {
      background: var(--dome-navy-tint);
    }
    li.none {
      color: var(--dome-muted);
      cursor: default;
    }
  `,
})
export class JournalPicker {
  private readonly api = inject(EntriesApi);
  readonly inputId = input.required<string>();
  readonly describedBy = input('');
  readonly initial = input('');
  readonly picked = output<Journal | null>();

  protected readonly query = signal('');
  protected readonly results = signal<Journal[]>([]);
  protected readonly open = signal(false);
  protected readonly index = signal(-1);
  protected readonly val = val;
  /** An answer to older words is dropped. */
  private asked = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => this.query.set(this.initial()));
  }

  protected search(text: string): void {
    this.query.set(text);
    this.picked.emit(null);
    clearTimeout(this.timer);
    if (text.trim().length < 2) {
      this.open.set(false);
      return;
    }
    const asked = ++this.asked;
    this.timer = setTimeout(async () => {
      try {
        const found = await firstValueFrom(this.api.journals(text.trim(), 8));
        if (asked !== this.asked) return;
        this.results.set(found);
        this.index.set(-1);
        this.open.set(true);
      } catch {
        this.open.set(false);
      }
    }, 200);
  }

  protected key(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.open.set(false);
      return;
    }
    if (!this.open() || !this.results().length) return;
    const last = this.results().length - 1;
    if (event.key === 'ArrowDown') this.index.update((i) => (i >= last ? 0 : i + 1));
    else if (event.key === 'ArrowUp') this.index.update((i) => (i <= 0 ? last : i - 1));
    else if (event.key === 'Enter' && this.index() >= 0) this.pick(this.results()[this.index()]);
    else return;
    event.preventDefault();
  }

  protected pick(journal: Journal, event?: Event): void {
    event?.preventDefault();
    this.query.set(journal.name);
    this.open.set(false);
    this.picked.emit(journal);
  }

  protected hide(): void {
    this.open.set(false);
  }
}
