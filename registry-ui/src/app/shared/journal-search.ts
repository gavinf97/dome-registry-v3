import { Component, ElementRef, computed, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Observable, Subject, catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { EntriesApi } from '../core/api/entries.api';
import { Journal } from '../core/api/types';
import { val } from '../core/dom';
import { plural } from '../core/dome/labels';

export type JournalHint = Pick<Journal, 'id' | 'name' | 'entries' | 'usesRegistry'> & { issns?: string[] };

const SHOWN = 8;
const SHORTEST = 2;

/**
 * Search for a journal, with suggestions while a person types. Enter opens the suggestion that is
 * marked, and searches when none is. Before any words it offers the journals with most entries.
 */
@Component({
  selector: 'app-journal-search',
  template: `
    <form role="search" class="input-row" (submit)="submit($event)">
      <label class="visually-hidden" [for]="inputId">Search journals by name or ISSN</label>
      <div class="box">
        <input
          #box
          type="text"
          class="input"
          role="combobox"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          aria-autocomplete="list"
          enterkeyhint="search"
          placeholder="Journal name or ISSN"
          [id]="inputId"
          [value]="text()"
          [attr.aria-expanded]="listed()"
          [attr.aria-controls]="listId"
          [attr.aria-activedescendant]="listed() && index() >= 0 ? listId + '-' + index() : null"
          (input)="type(val($event))"
          (focus)="wanted.set(true)"
          (click)="wanted.set(true)"
          (keydown)="key($event)"
          (blur)="close()"
        />
        @if (text()) {
          <button type="button" class="clear" aria-label="Clear the search" (mousedown)="$event.preventDefault()" (click)="clear()">
            <i class="icon icon-common icon-times" aria-hidden="true"></i>
          </button>
        }
        <!-- A press on the panel, such as on its scroll bar, keeps the focus in the box. -->
        <div class="panel" [hidden]="!panel()" (mousedown)="$event.preventDefault()">
          @if (!typed()) {
            <p class="group" aria-hidden="true">Journals with most entries</p>
          }
          @if (!rows().length) {
            <p class="none">{{ searching() ? 'Searching' : 'No journal in the list matches' }}</p>
          }
          <ul role="listbox" [id]="listId" [attr.aria-label]="typed() ? 'Journals that match' : 'Journals with most entries'">
            @for (row of rows(); track row.id; let i = $index) {
              <li role="option" tabindex="-1" [id]="listId + '-' + i" [attr.aria-selected]="i === index()" (click)="open(row)" (keydown.enter)="open(row)">
                <i class="icon icon-common icon-book" aria-hidden="true"></i>
                <span class="name">
                  @for (part of parts(row.name); track $index) {
                    @if (part.hit) {
                      <b>{{ part.text }}</b>
                    } @else {
                      <span>{{ part.text }}</span>
                    }
                  }
                </span>&ngsp;
                @if (row.usesRegistry) {
                  <span class="uses-badge">Uses DOME Registry</span>&ngsp;
                }
                <span class="count">{{ plural(row.entries, 'entry', 'entries') }}</span>
              </li>
            }
          </ul>
        </div>
      </div>
      <button type="submit" class="button button-search">
        <i class="icon icon-common icon-search" aria-hidden="true"></i> Search
      </button>
      <span class="visually-hidden" role="status">{{ said() }}</span>
    </form>
  `,
  styles: `
    .box {
      position: relative;
      flex: 1 1 14rem;
      min-width: 0;
    }
    .box .input {
      width: 100%;
      padding-right: 44px;
    }
    @media (max-width: 575px) {
      /* Under the name, as there is no room beside it. */
      li > .uses-badge {
        grid-row: 2;
        grid-column: 2;
        justify-self: start;
      }
    }
    @media (max-width: 479px) {
      .button {
        flex: 1 1 100%;
      }
    }
    .clear {
      position: absolute;
      top: 4px;
      right: 4px;
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      padding: 0;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      color: var(--dome-muted);
      cursor: pointer;
    }
    .clear:hover {
      color: var(--dome-navy);
    }
    .clear:focus-visible {
      outline-color: var(--dome-orange-dark);
    }
    .panel {
      position: absolute;
      z-index: 20;
      inset: calc(100% + 4px) 0 auto;
      max-height: min(24rem, 60vh);
      overflow-y: auto;
      border: 2px solid var(--dome-orange);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
      color: var(--dome-ink);
      text-align: left;
    }
    .group,
    .none {
      margin: 0;
      padding: var(--space-2) var(--space-4);
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }
    .group {
      border-bottom: 1px solid var(--dome-border);
      background: var(--dome-pale-tint);
      color: var(--dome-navy);
      font-weight: 700;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto auto;
      gap: var(--space-1) var(--space-3);
      align-items: baseline;
      padding: var(--space-2) var(--space-4);
      border-left: 4px solid transparent;
      line-height: 1.35;
      cursor: pointer;
    }
    li + li {
      border-top: 1px solid var(--dome-border);
    }
    li:hover,
    li[aria-selected='true'] {
      border-left-color: var(--dome-orange);
      background: var(--dome-pale-tint);
    }
    li .icon {
      color: var(--dome-navy);
    }
    .name {
      min-width: 0;
      color: var(--dome-navy);
    }
    .uses-badge {
      grid-row: 1;
      grid-column: 3;
    }
    .count {
      grid-column: 4;
      color: var(--dome-muted);
      font-size: var(--text-sm);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `,
})
export class JournalSearch {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);
  /** The words of the search on the page. */
  readonly words = input('');
  /** Offered before any words are typed. */
  readonly largest = input<readonly JournalHint[]>([]);
  readonly searched = output<string>();

  protected readonly inputId = 'journal-search';
  protected readonly listId = 'journal-search-list';
  protected readonly val = val;
  protected readonly plural = plural;
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  protected readonly text = linkedSignal(() => this.words());
  protected readonly wanted = signal(false);
  protected readonly index = signal(-1);
  private readonly found = signal<{ words: string; rows: readonly JournalHint[]; failed?: boolean }>({ words: '', rows: [] });
  private readonly asked = new Subject<string>();

  protected readonly typed = computed(() => this.text().trim().length >= SHORTEST);
  protected readonly rows = computed(() => (this.typed() ? this.found().rows : this.largest().slice(0, SHOWN)));
  protected readonly searching = computed(() => this.found().words !== this.text().trim());
  protected readonly panel = computed(
    () => this.wanted() && (this.rows().length > 0 || (this.typed() && !this.found().failed)),
  );
  protected readonly listed = computed(() => this.panel() && this.rows().length > 0);
  protected readonly said = computed(() => {
    if (!this.panel()) return '';
    if (this.typed() && this.searching()) return '';
    return this.rows().length ? `${plural(this.rows().length, 'journal')} suggested` : 'No journal in the list matches';
  });

  constructor() {
    this.asked
      .pipe(
        map((text) => text.trim()),
        debounceTime(200),
        distinctUntilChanged(),
        // An older question is dropped, and its request is cancelled.
        switchMap((words): Observable<{ words: string; rows: readonly JournalHint[]; failed?: boolean }> =>
          words.length < SHORTEST
            ? of({ words, rows: [] })
            : this.api.journals(words, SHOWN).pipe(
                map((rows) => ({ words, rows })),
                catchError(() => of({ words, rows: [], failed: true })),
              ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((found) => {
        this.found.set(found);
        this.index.set(-1);
      });
  }

  protected type(text: string): void {
    this.text.set(text);
    this.index.set(-1);
    this.wanted.set(true);
    this.asked.next(text);
  }

  protected clear(): void {
    this.type('');
    this.box().nativeElement.focus();
  }

  protected key(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.close();
      return;
    }
    if (event.key === 'Enter' && this.listed() && this.index() >= 0) {
      event.preventDefault();
      this.open(this.rows()[this.index()]);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    this.wanted.set(true);
    const last = this.rows().length - 1;
    if (last < 0) return;
    this.index.update((i) => (event.key === 'ArrowDown' ? (i >= last ? 0 : i + 1) : i <= 0 ? last : i - 1));
    document.getElementById(`${this.listId}-${this.index()}`)?.scrollIntoView({ block: 'nearest' });
  }

  protected open(journal: JournalHint): void {
    this.close();
    void this.router.navigate(['/journals', journal.id]);
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.close();
    this.searched.emit(this.text().trim());
  }

  protected close(): void {
    this.wanted.set(false);
    this.index.set(-1);
  }

  /** Cuts a name around the typed words, so the match stands out. */
  protected parts(name: string): { text: string; hit: boolean }[] {
    const words = this.text().trim();
    const at = this.typed() ? name.toLowerCase().indexOf(words.toLowerCase()) : -1;
    if (at < 0) return [{ text: name, hit: false }];
    const end = at + words.length;
    return [
      { text: name.slice(0, at), hit: false },
      { text: name.slice(at, end), hit: true },
      { text: name.slice(end), hit: false },
    ].filter((part) => part.text);
  }
}
