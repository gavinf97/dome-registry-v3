import { Component, inject, input, signal } from '@angular/core';
import { Announcer } from '../core/announcer';

@Component({
  selector: 'app-copy-button',
  template: `
    <button type="button" class="button button-small" (click)="copy()">
      <i class="icon icon-common" [class]="done() ? 'icon-check' : 'icon-copy'" aria-hidden="true"></i>
      {{ done() ? 'Copied' : label() }}
      @if (what()) {
        <span class="visually-hidden">{{ what() }}</span>
      }
    </button>
  `,
})
export class CopyButton {
  private readonly announcer = inject(Announcer);
  readonly text = input.required<string>();
  readonly label = input('Copy');
  /** What is copied, for screen readers when several buttons say "Copy". */
  readonly what = input('');
  protected readonly done = signal(false);

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.text());
      this.done.set(true);
      this.announcer.say('Copied');
      setTimeout(() => this.done.set(false), 2500);
    } catch {
      this.announcer.say('Your browser did not allow the copy. Select the text instead.');
    }
  }
}
