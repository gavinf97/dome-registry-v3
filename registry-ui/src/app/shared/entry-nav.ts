import { Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DOME_SECTIONS } from '../core/dome/fields';

export interface EntryNavExtra {
  id: string;
  label: string;
}

/** The id of a field on the page. */
export const anchorOf = (path: string): string => path.replace('/', '-');

/** The four sections and 21 fields of an entry beside it. The part in view is marked and opened. */
@Component({
  selector: 'app-entry-nav',
  imports: [RouterLink],
  template: `
    <nav aria-label="Parts of this entry">
      <ul class="sections">
        @for (s of sections; track s.key) {
          <li>
            <a
              class="section"
              [routerLink]="[]"
              [fragment]="s.key"
              queryParamsHandling="preserve"
              [class.is-active]="activeSection() === s.key"
              [attr.aria-current]="activeSection() === s.key ? 'location' : null"
            >
              <span class="letter" aria-hidden="true">{{ s.letter }}</span>
              <span class="name">{{ s.label }}</span>
              @if (done(); as of) {
                <span class="count">{{ of[s.key] ?? 0 }}/{{ s.fields.length }}<span class="visually-hidden"> reported</span></span>
              }
            </a>
            @if (activeSection() === s.key) {
              <ul class="fields">
                @for (f of s.fields; track f.path) {
                  <li>
                    <a
                      [routerLink]="[]"
                      [fragment]="anchor(f.path)"
                      queryParamsHandling="preserve"
                      [class.is-active]="active() === anchor(f.path)"
                      [attr.aria-current]="active() === anchor(f.path) ? 'true' : null"
                    >
                      <span class="dot" [class.is-empty]="empty().has(f.path)" aria-hidden="true"></span>
                      {{ f.label }}
                      @if (empty().has(f.path)) {
                        <span class="visually-hidden">, no information</span>
                      }
                    </a>
                  </li>
                }
              </ul>
            }
          </li>
        }
      </ul>
      @if (extras().length) {
        <ul class="extras">
          @for (x of extras(); track x.id) {
            <li>
              <a
                [routerLink]="[]"
                [fragment]="x.id"
                queryParamsHandling="preserve"
                [class.is-active]="active() === x.id"
                [attr.aria-current]="active() === x.id ? 'true' : null"
                >{{ x.label }}</a
              >
            </li>
          }
        </ul>
      }
    </nav>
  `,
  styleUrl: './entry-nav.scss',
})
export class EntryNav {
  readonly extras = input<readonly EntryNavExtra[]>([]);
  /** Fields reported, by section. */
  readonly done = input<Record<string, number> | null>(null);
  /** Paths of the fields that hold no information. */
  readonly empty = input<ReadonlySet<string>>(new Set());

  protected readonly sections = DOME_SECTIONS;
  protected readonly anchor = anchorOf;
  protected readonly active = signal('');
  protected readonly activeSection = computed(() => {
    const id = this.active();
    return DOME_SECTIONS.find((s) => id === s.key || s.fields.some((f) => anchorOf(f.path) === id))?.key ?? '';
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const page = host.ownerDocument;
    let waiting = false;
    const look = (): void => {
      waiting = false;
      const ids = [
        ...DOME_SECTIONS.flatMap((s) => [s.key as string, ...s.fields.map((f) => anchorOf(f.path))]),
        ...this.extras().map((x) => x.id),
      ];
      const line = window.innerHeight * 0.3;
      let found = DOME_SECTIONS[0].key as string;
      for (const id of ids) {
        const top = page.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) found = id;
      }
      this.active.set(found);
    };
    const soon = (): void => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(look);
    };
    afterRenderEffect(() => {
      this.extras();
      soon();
    });
    window.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', soon);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('scroll', soon);
      window.removeEventListener('resize', soon);
    });
  }
}
