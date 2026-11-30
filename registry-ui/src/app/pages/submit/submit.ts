import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { Resolved } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { AuthStore } from '../../core/auth/auth.store';
import { val } from '../../core/dom';
import { JournalRequestForm } from './journal-request';
import { PdfPicker } from './pdf-picker';
import { Steps } from './steps';
import { SubmitSession } from './submit-session';

/** Step 1. Finds the paper, shows what will be filled in, and starts a draft. */
@Component({
  selector: 'app-submit',
  imports: [DatePipe, JournalRequestForm, PdfPicker, RouterLink, Steps],
  templateUrl: './submit.html',
  styleUrl: './submit.scss',
})
export class Submit {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);
  private readonly session = inject(SubmitSession);
  private readonly announcer = inject(Announcer);
  protected readonly auth = inject(AuthStore);

  protected readonly val = val;
  protected readonly identifier = signal('');
  protected readonly title = signal('');
  protected readonly byTitle = signal(false);
  protected readonly resolved = signal<Resolved | null>(null);
  protected readonly lookedUp = signal('');
  protected readonly pdfs = signal<readonly File[]>([]);
  protected readonly lookupProblem = signal('');
  protected readonly startProblem = signal('');
  protected readonly busy = signal<'' | 'lookup' | 'start'>('');

  protected readonly ready = computed(() =>
    this.byTitle() ? this.title().trim() !== '' : this.resolved() !== null,
  );

  protected readonly drafts = rxResource({
    params: () => this.auth.signedIn(),
    stream: ({ params }) => (params ? this.api.mine({ state: 'draft', limit: 3 }) : of(null)),
  });

  protected async lookup(event: Event): Promise<void> {
    event.preventDefault();
    const identifier = this.identifier().trim();
    if (!identifier) {
      this.lookupProblem.set('Enter a DOI, a PubMed ID, a PubMed Central ID or a web address.');
      return;
    }
    this.busy.set('lookup');
    this.lookupProblem.set('');
    this.resolved.set(null);
    try {
      const found = await firstValueFrom(this.api.resolve(identifier));
      this.resolved.set(found);
      this.lookedUp.set(identifier);
      this.announcer.say(`Found: ${found.publication.title}`);
    } catch (error) {
      this.lookupProblem.set(errorMessage(error));
    } finally {
      this.busy.set('');
    }
  }

  protected async start(route: 'copilot' | 'manual'): Promise<void> {
    if (!this.ready() || this.busy()) return;
    this.busy.set('start');
    this.startProblem.set('');
    try {
      const body = this.byTitle()
        ? { publication: { title: this.title().trim() } }
        : { identifier: this.lookedUp() };
      const working = await firstValueFrom(this.api.create(body));
      this.session.start(working.id, this.resolved(), this.pdfs());
      await this.router.navigate(
        route === 'copilot' ? ['/submit', working.id, 'copilot'] : ['/submit', working.id],
      );
    } catch (error) {
      this.startProblem.set(errorMessage(error));
    } finally {
      this.busy.set('');
    }
  }
}
