import { Component, ElementRef, booleanAttribute, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { RichText } from './rich-text';

/** Answers taller than this are cut until the reader opens them. */
const TALL = 420;

/** An answer, with its Markdown shown as intended. A long one opens on request. */
@Component({
  selector: 'app-answer-text',
  imports: [RichText],
  template: `
    @if (text().trim()) {
      <div #box class="box" [class.is-cut]="foldable() && isTall() && !open()">
        @if (nothing()) {
          <p class="none">{{ text().trim() }}</p>
        } @else {
          <app-rich-text [text]="text().trim()" />
        }
      </div>
      @if (foldable() && isTall()) {
        <button type="button" class="link-button small" [attr.aria-expanded]="open()" (click)="open.set(!open())">
          {{ open() ? 'Show less' : 'Show the whole answer' }}
        </button>
      }
    } @else {
      <p class="none">{{ emptyText() }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .box.is-cut {
      max-height: 340px;
      overflow: hidden;
      border-bottom: 1px dashed var(--dome-border);
      margin-bottom: var(--space-2);
    }

    .none {
      margin: 0;
      color: var(--dome-muted);
      font-style: italic;
    }
  `,
})
export class AnswerText {
  readonly text = input.required<string>();
  readonly emptyText = input('No answer given.');
  readonly foldable = input(false, { transform: booleanAttribute });
  /** The set phrase for "the paper does not say". Shown quietly, and never hidden. */
  protected readonly nothing = computed(() => /^not enough information is available\.?$/i.test(this.text().trim()));
  protected readonly open = signal(false);
  protected readonly isTall = signal(false);
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    effect((done) => {
      this.text();
      const box = this.box()?.nativeElement;
      if (!box || !this.foldable() || typeof ResizeObserver === 'undefined') return;
      const look = (): void => this.isTall.set(box.scrollHeight > TALL);
      const observer = new ResizeObserver(look);
      observer.observe(host.nativeElement);
      look();
      done(() => observer.disconnect());
    });
  }
}
