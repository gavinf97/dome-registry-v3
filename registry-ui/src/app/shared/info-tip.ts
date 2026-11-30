import { Component, ElementRef, HostListener, inject, input, signal } from '@angular/core';

let next = 0;

/** A small "i" that explains something. Opens on hover, focus and press, and closes with Escape. */
@Component({
  selector: 'app-info-tip',
  template: `
    <button
      type="button"
      [attr.aria-label]="'About ' + about()"
      [attr.aria-describedby]="open() ? id : null"
      [attr.aria-expanded]="open()"
      (click)="pinned.set(!pinned()); open.set(pinned())"
      (focus)="open.set(true)"
      (blur)="pinned.set(false); open.set(false)"
    >
      <span aria-hidden="true">i</span>
    </button>
    @if (open()) {
      <span role="tooltip" [id]="id"><ng-content /></span>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
      vertical-align: middle;
      font-weight: 400;
      line-height: 1.4;
    }

    button {
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      padding: 0;
      border: 1.5px solid var(--dome-muted);
      border-radius: 50%;
      background: var(--dome-surface);
      color: var(--dome-navy);
      font-size: var(--text-xs);
      font-weight: 700;
      line-height: 1;
      cursor: help;
      scale: 0.83;
    }

    button:hover,
    button[aria-expanded='true'] {
      border-color: var(--dome-navy);
      background: var(--dome-navy);
      color: var(--dome-surface);
    }

    [role='tooltip'] {
      position: absolute;
      z-index: 20;
      top: calc(100% + 4px);
      left: 50%;
      width: max-content;
      max-width: min(20rem, 76vw);
      padding: var(--space-2) var(--space-3);
      border: 1px solid var(--dome-navy);
      border-radius: var(--radius-control);
      background: var(--dome-surface);
      color: var(--dome-ink);
      font-size: var(--text-sm);
      text-align: left;
      text-transform: none;
      translate: calc(-50% + var(--shift, 0px)) 0;
    }

    /* Room for the pointer on its way to the words. */
    [role='tooltip']::before {
      content: '';
      position: absolute;
      right: 0;
      bottom: 100%;
      left: 0;
      height: 8px;
    }
  `,
})
export class InfoTip {
  /** What it explains, for people who cannot see the place it stands in. */
  readonly about = input.required<string>();
  protected readonly id = `tip-${next++}`;
  protected readonly open = signal(false);
  protected readonly pinned = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  @HostListener('mouseenter') protected enter(): void {
    this.open.set(true);
    // Keeps the words on the screen near its edges.
    const { left, width } = this.host.getBoundingClientRect();
    const half = Math.min(160, window.innerWidth * 0.38) + 8;
    const middle = left + width / 2;
    const shift = Math.max(0, half - middle) + Math.min(0, document.documentElement.clientWidth - half - middle);
    this.host.style.setProperty('--shift', `${shift}px`);
  }

  @HostListener('mouseleave') protected leave(): void {
    if (!this.pinned()) this.open.set(false);
  }

  @HostListener('keydown.escape') protected close(): void {
    this.pinned.set(false);
    this.open.set(false);
  }
}
