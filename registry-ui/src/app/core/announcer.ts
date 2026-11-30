import { Injectable, signal } from '@angular/core';

/** One polite live region for the whole site. The shell shows it to screen readers only. */
@Injectable({ providedIn: 'root' })
export class Announcer {
  private readonly text = signal('');
  readonly message = this.text.asReadonly();

  say(message: string): void {
    // Clear first so the same sentence is read out twice when it happens twice.
    this.text.set('');
    setTimeout(() => this.text.set(message), 50);
  }
}
