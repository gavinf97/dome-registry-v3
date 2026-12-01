import { Component, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { AdminAccount } from '../../core/api/types';
import { val } from '../../core/dom';

/** Finds an account by name or ORCID iD. */
@Component({
  selector: 'app-account-picker',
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
        (blur)="open.set(false)"
      />
      @if (open()) {
        <ul role="listbox" [id]="inputId() + '-list'" aria-label="People">
          @for (account of results(); track account.id; let i = $index) {
            <li
              role="option"
              [id]="inputId() + '-' + i"
              [attr.aria-selected]="i === index()"
              (mousedown)="pick(account, $event)"
            >
              {{ account.name }}
              @if (account.orcid) {
                <span class="muted small">{{ account.orcid }}</span>
              }
            </li>
          } @empty {
            <li class="none" role="option" aria-selected="false" aria-disabled="true">No account matches.</li>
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
      max-height: 14rem;
      margin: 2px 0 0;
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
export class AccountPicker {
  private readonly api = inject(AdminApi);
  readonly inputId = input.required<string>();
  readonly describedBy = input('');
  readonly picked = output<{ id: string; name: string } | null>();

  protected readonly query = signal('');
  protected readonly results = signal<AdminAccount[]>([]);
  protected readonly open = signal(false);
  protected readonly index = signal(-1);
  protected readonly val = val;
  /** An answer to older words is dropped. */
  private asked = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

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
        const page = await firstValueFrom(this.api.accounts({ q: text.trim(), limit: 8 }));
        if (asked !== this.asked) return;
        this.results.set(page.items.filter((a) => !a.suspended));
        this.index.set(-1);
        this.open.set(true);
      } catch {
        this.open.set(false);
      }
    }, 200);
  }

  protected key(event: KeyboardEvent): void {
    if (!this.open()) return;
    const last = this.results().length - 1;
    if (event.key === 'Escape') {
      this.open.set(false);
      event.stopPropagation();
    } else if (event.key === 'ArrowDown' && last >= 0) this.index.update((i) => (i >= last ? 0 : i + 1));
    else if (event.key === 'ArrowUp' && last >= 0) this.index.update((i) => (i <= 0 ? last : i - 1));
    else if (event.key === 'Enter' && this.index() >= 0) this.pick(this.results()[this.index()]);
    else return;
    event.preventDefault();
  }

  protected pick(account: AdminAccount, event?: Event): void {
    event?.preventDefault();
    this.query.set(account.name);
    this.open.set(false);
    this.picked.emit({ id: account.id, name: account.name });
  }
}
