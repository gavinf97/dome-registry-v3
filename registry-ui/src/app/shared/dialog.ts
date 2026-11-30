import { Component, ElementRef, input, output, viewChild } from '@angular/core';

/** The browser's own modal dialog. It traps focus, closes on Escape and returns focus. */
@Component({
  selector: 'app-dialog',
  template: `
    <dialog #dialog [attr.aria-labelledby]="headingId" (close)="closed.emit()">
      <div class="head">
        <h2 [id]="headingId">{{ heading() }}</h2>
        <button type="button" class="close" (click)="close()" aria-label="Close">
          <i class="icon icon-common icon-times" aria-hidden="true"></i>
        </button>
      </div>
      <ng-content />
    </dialog>
  `,
  styles: `
    dialog {
      width: min(36rem, calc(100vw - 2 * var(--space-4)));
      max-height: calc(100vh - 2 * var(--space-5));
      padding: var(--space-5);
      overflow-y: auto;
      border: 0;
      border-top: 3px solid var(--dome-orange);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
      color: var(--dome-ink);
    }
    dialog::backdrop {
      background: color-mix(in srgb, var(--dome-navy-deep) 60%, transparent);
    }
    .head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--space-4);
      margin-bottom: var(--space-3);
    }
    h2 {
      margin: 0;
      font-size: var(--text-xl);
    }
    .close {
      min-width: 36px;
      min-height: 36px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      color: var(--dome-navy);
      font-size: 1.1rem;
      cursor: pointer;
    }
    .close:hover {
      background: var(--dome-surface-alt);
    }
  `,
})
export class Dialog {
  private static next = 0;
  protected readonly headingId = `dialog-${Dialog.next++}`;
  readonly heading = input.required<string>();
  readonly closed = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(): void {
    const element = this.dialog().nativeElement;
    if (!element.open) element.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }
}
