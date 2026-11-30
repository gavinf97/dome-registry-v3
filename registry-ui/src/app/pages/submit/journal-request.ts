import { Component, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { val } from '../../core/dom';

/** Asks an admin to add a journal. The entry can still be written and sent meanwhile. */
@Component({
  selector: 'app-journal-request',
  template: `
    @if (sent()) {
      <p role="status">Your request was sent. A DOME admin will add the journal or write to you.</p>
    } @else {
      <details>
        <summary>Ask for this journal to be added</summary>
        <form (submit)="send($event)">
          <div class="field">
            <label for="request-name">Journal or conference name</label>
            <input id="request-name" class="input" [value]="name() ?? suggested()" (input)="name.set(val($event))" />
          </div>
          <div class="field">
            <label for="request-issn">ISSN (optional)</label>
            <input id="request-issn" class="input input-narrow" [value]="issn()" (input)="issn.set(val($event))" />
          </div>
          <div class="field">
            <label for="request-url">Web address (optional)</label>
            <input id="request-url" type="url" class="input" [value]="url()" (input)="url.set(val($event))" />
          </div>
          @if (problem()) {
            <p class="field-error" role="alert">{{ problem() }}</p>
          }
          <button type="submit" class="button button-small">Send request</button>
        </form>
      </details>
    }
  `,
  styles: `
    form {
      margin-top: var(--space-3);
    }
  `,
})
export class JournalRequestForm {
  private readonly api = inject(EntriesApi);
  readonly suggested = input('');
  readonly entryId = input('');
  protected readonly name = signal<string | null>(null);
  protected readonly issn = signal('');
  protected readonly url = signal('');
  protected readonly problem = signal('');
  protected readonly sent = signal(false);
  protected readonly val = val;

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    const name = (this.name() ?? this.suggested()).trim();
    if (!name) {
      this.problem.set('Give the name of the journal.');
      return;
    }
    this.problem.set('');
    try {
      await firstValueFrom(
        this.api.requestJournal({
          name,
          ...(this.issn().trim() ? { issn: this.issn().trim() } : {}),
          ...(this.url().trim() ? { url: this.url().trim() } : {}),
          ...(this.entryId() ? { entryId: this.entryId() } : {}),
        }),
      );
      this.sent.set(true);
    } catch (error) {
      this.problem.set(errorMessage(error));
    }
  }
}
