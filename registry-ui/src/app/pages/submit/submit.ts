import { DatePipe } from '@angular/common';
import { Component, DOCUMENT, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, of } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { CopilotApi } from '../../core/api/copilot.api';
import { EntriesApi } from '../../core/api/entries.api';
import { Resolved } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { AuthStore } from '../../core/auth/auth.store';
import { val } from '../../core/dom';
import { AboutCopilot } from '../../shared/about-copilot';
import { CopilotBanner } from '../../shared/copilot-banner';
import { CopilotMark } from '../../shared/copilot-mark';
import { JournalRequestForm } from './journal-request';
import { InfoTip } from '../../shared/info-tip';
import { PdfPicker } from './pdf-picker';
import { Steps } from './steps';
import { SubmitSession } from './submit-session';

/** Step 1. Finds the paper, shows what will be filled in, and starts a draft. */
@Component({
  selector: 'app-submit',
  imports: [AboutCopilot, CopilotBanner, CopilotMark, DatePipe, InfoTip, JournalRequestForm, PdfPicker, RouterLink, Steps],
  templateUrl: './submit.html',
  styleUrl: './submit.scss',
})
export class Submit {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);
  private readonly session = inject(SubmitSession);
  private readonly announcer = inject(Announcer);
  private readonly copilot = inject(CopilotApi);
  private readonly document = inject(DOCUMENT);
  protected readonly auth = inject(AuthStore);

  protected readonly val = val;
  protected readonly identifier = signal('');
  protected readonly title = signal('');
  protected readonly resolved = signal<Resolved | null>(null);
  protected readonly lookedUp = signal('');
  protected readonly pdfs = signal<readonly File[]>([]);
  protected readonly lookupProblem = signal('');
  protected readonly startProblem = signal('');
  protected readonly busy = signal<'' | 'lookup' | 'start'>('');

  /** DOME Copilot needs something to read. By hand, a person can start with nothing. */
  protected readonly ready = computed(() => this.pdfs().length > 0 || this.resolved() !== null);

  protected readonly drafts = rxResource({
    params: () => this.auth.signedIn(),
    stream: ({ params }) => (params ? this.api.mine({ state: 'draft', limit: 3 }) : of(null)),
  });

  /** Only to name the model. The page works without it. */
  protected readonly options = rxResource({
    params: () => this.auth.signedIn(),
    stream: ({ params }) => (params ? this.copilot.options().pipe(catchError(() => of(null))) : of(null)),
  });

  /** A paper that was found belongs to the identifier it was found by. */
  protected change(identifier: string): void {
    this.identifier.set(identifier);
    this.resolved.set(null);
    this.lookupProblem.set('');
  }

  protected async lookup(event?: Event): Promise<void> {
    event?.preventDefault();
    const identifier = this.identifier().trim();
    if (!identifier) {
      this.lookupProblem.set('Enter an identifier to look up. You can also go on without one.');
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
      this.lookupProblem.set(`${errorMessage(error)} To go on without it, empty the field.`);
    } finally {
      this.busy.set('');
    }
  }

  protected async start(route: 'copilot' | 'manual'): Promise<void> {
    if (this.busy()) return;
    this.startProblem.set('');
    // An identifier that was typed and not looked up yet is looked up now.
    if (this.identifier().trim() && !this.resolved()) {
      await this.lookup();
      if (!this.resolved()) {
        this.document.getElementById('identifier')?.focus();
        return;
      }
    }
    if (route === 'copilot' && !this.ready()) {
      this.startProblem.set('Add the PDF of the paper, or find the paper by its DOI.');
      this.document.getElementById('pdf')?.focus();
      return;
    }
    this.busy.set('start');
    try {
      const title = this.title().trim();
      const body = this.resolved()
        ? { identifier: this.lookedUp() }
        : { publication: title ? { title } : {} };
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
