import { Component, DOCUMENT, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage, errorStatus } from '../../core/api/api-error';
import { CopilotApi } from '../../core/api/copilot.api';
import { EntriesApi } from '../../core/api/entries.api';
import { Announcer } from '../../core/announcer';
import { HasUnsavedWork } from '../../core/auth/guards';
import { DOME_SECTIONS } from '../../core/dome/fields';
import { checked, val } from '../../core/dom';
import { RunState, answersToSave, applyEvent, newRun, questionState } from '../../core/editor/draft-answers';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PdfPicker } from './pdf-picker';
import { Steps } from './steps';
import { SubmitSession } from './submit-session';

const SAVE_AFTER_MS = 1500;

type Phase = 'choose' | 'running' | 'saving' | 'finished' | 'stopped' | 'failed';

/** Steps 2 and 3. Chooses a model, says where the paper goes, and shows the draft arriving. */
@Component({
  selector: 'app-copilot',
  imports: [LoadError, Loading, PdfPicker, RouterLink, Steps],
  templateUrl: './copilot.html',
  styleUrl: './copilot.scss',
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class CopilotPage implements HasUnsavedWork {
  private readonly copilot = inject(CopilotApi);
  private readonly entries = inject(EntriesApi);
  private readonly session = inject(SubmitSession);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly document = inject(DOCUMENT);

  readonly id = input.required<string>();
  protected readonly sections = DOME_SECTIONS;
  protected readonly val = val;
  protected readonly checked = checked;

  protected readonly options = rxResource({ stream: () => this.copilot.options() });
  protected readonly working = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.entries.working(params),
  });

  protected readonly phase = signal<Phase>('choose');
  protected readonly choice = signal('');
  protected readonly provider = signal('');
  protected readonly model = signal('');
  protected readonly key = signal('');
  protected readonly consent = signal(false);
  protected readonly pdfs = signal<readonly File[]>([]);
  protected readonly useFullText = signal(false);
  protected readonly problem = signal('');
  protected readonly run = signal<RunState>(newRun());
  protected readonly kept = signal(0);
  private abort: AbortController | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> = Promise.resolve();
  /** Saved in this run. An answer is sent once, because a second copy would count as an edit. */
  private readonly saved = new Set<string>();
  private readonly keptPaths = new Set<string>();

  protected readonly resolved = computed(() =>
    this.session.entryId() === this.id() ? this.session.resolved() : this.found(),
  );
  private readonly found = signal<ReturnType<SubmitSession['resolved']>>(null);

  protected readonly own = computed(() =>
    this.options.hasValue()
      ? (this.options.value().ownKey.find((o) => o.id === this.provider()) ?? this.options.value().ownKey[0])
      : undefined,
  );
  protected readonly hasSource = computed(() => this.pdfs().length > 0 || this.useFullText());
  protected readonly canStart = computed(() => {
    if (!this.hasSource() || !this.consent()) return false;
    return this.choice() === 'default' || (this.choice() === 'own' && this.key().trim() !== '');
  });
  protected readonly doneCount = computed(() => this.run().answers.size);
  protected readonly missingCount = computed(
    () => [...this.run().answers.values()].filter((a) => a.quote === null).length,
  );

  constructor() {
    effect(() => {
      if (this.session.entryId() === this.id()) this.pdfs.set(this.session.pdfs());
    });
    effect(() => {
      if (this.options.hasValue() && !this.choice()) {
        this.choice.set(this.options.value().default.available ? 'default' : 'own');
      }
    });
    effect(() => {
      if (this.resolved()?.fullText) this.useFullText.set(true);
    });
    // After a reload the details of the paper are gone, so look them up again.
    effect(() => {
      if (this.session.entryId() === this.id() || !this.working.hasValue()) return;
      const { doi, pmid, pmcid } = this.working.value().publication;
      const identifier = doi || pmid || pmcid;
      if (identifier) void this.lookAgain(identifier);
    });
    inject(DestroyRef).onDestroy(() => {
      this.abort?.abort();
      clearTimeout(this.saveTimer);
      this.forgetKey();
    });
  }

  private async lookAgain(identifier: string): Promise<void> {
    try {
      this.found.set(await firstValueFrom(this.entries.resolve(identifier)));
    } catch {
      // Only means that open full text is not offered.
    }
  }

  private forgetKey(): void {
    this.key.set('');
  }

  /** Agreeing to one company does not carry over to another. */
  protected choose(choice: 'default' | 'own'): void {
    this.choice.set(choice);
    this.consent.set(false);
    if (choice === 'default') this.forgetKey();
  }

  protected chooseProvider(id: string): void {
    this.provider.set(id);
    this.model.set('');
    this.consent.set(false);
    this.forgetKey();
  }

  protected state(path: string): { text: string; tone: string } {
    switch (questionState(this.run(), path)) {
      case 'drafted':
        return { text: 'Drafted, sentence found', tone: 'is-done' };
      case 'unverified':
        return { text: 'Drafted, check the sentence', tone: 'is-check' };
      case 'missing':
        return { text: 'Nothing found in the paper', tone: 'is-missing' };
      default:
        return { text: this.phase() === 'running' ? 'Waiting' : 'Not drafted', tone: '' };
    }
  }

  protected async start(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canStart() || !this.options.hasValue()) return;
    const own = this.choice() === 'own' ? this.own() : undefined;
    this.problem.set('');
    this.run.set(newRun());
    this.saved.clear();
    this.keptPaths.clear();
    this.kept.set(0);
    this.phase.set('running');
    this.abort = new AbortController();
    // The form is gone, so start reading at the progress.
    setTimeout(() => {
      this.document.getElementById('progress')?.focus({ preventScroll: true });
      this.document.defaultView?.scrollTo({ top: 0 });
    });
    const key = this.key().trim();
    try {
      const events = this.copilot.run(
        {
          entryId: this.id(),
          choice: own ? own.id : 'default',
          model: own ? this.model() || own.models[0] : undefined,
          consentVersion: this.options.value().default.consentVersion,
          pdfs: this.pdfs(),
          useOpenFullText: this.useFullText() && !this.pdfs().length,
          key: own ? key : undefined,
        },
        this.abort.signal,
      );
      // The run holds its own copy for one request. The field is emptied now.
      this.forgetKey();
      let announced = 0;
      for await (const e of events) {
        this.run.update((run) => applyEvent(run, e));
        if (e.type === 'answer') this.scheduleSave();
        if (this.doneCount() >= announced + 7) {
          announced = this.doneCount();
          this.announcer.say(`${announced} of 21 questions done`);
        }
        if (this.run().failed) break;
      }
    } catch (error) {
      if (!this.abort.signal.aborted) {
        this.run.update((run) => ({ ...run, failed: errorMessage(error) }));
      }
    }
    await this.finish(this.abort.signal.aborted);
  }

  protected cancel(): void {
    this.abort?.abort();
  }

  /** Called a moment after answers arrive. Each batch goes as one save, so a run makes a few. */
  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      // A fault here is not shown. The answers stay on the page and are sent again at the end.
      void this.saveArrived().catch(() => undefined);
    }, SAVE_AFTER_MS);
  }

  /**
   * Saves every answer that has arrived and is not saved yet, exactly as Copilot sent it and not
   * accepted. Tries once more when someone else saved in between.
   */
  private saveArrived(): Promise<void> {
    return (this.saving = this.saving
      .catch(() => undefined)
      .then(async () => {
        try {
          await this.saveOnce();
        } catch (error) {
          if (errorStatus(error) !== 409) throw error;
          await this.saveOnce();
        }
      }));
  }

  private async saveOnce(): Promise<void> {
    const latest = await firstValueFrom(this.entries.working(this.id()));
    const { answers, kept } = answersToSave(this.run(), latest, this.saved);
    for (const path of kept) this.keptPaths.add(path);
    this.kept.set(this.keptPaths.size);
    if (!answers.length) return;
    await firstValueFrom(this.entries.save(this.id(), { rev: latest.rev, answers }));
    for (const answer of answers) this.saved.add(answer.path);
  }

  private async finish(stopped: boolean): Promise<void> {
    const run = this.run();
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (run.answers.size) {
      this.phase.set('saving');
      try {
        await this.saveArrived();
      } catch (error) {
        this.problem.set(errorMessage(error));
        this.phase.set('failed');
        return;
      }
    }
    this.session.clear();
    this.phase.set(run.failed ? 'failed' : stopped ? 'stopped' : 'finished');
    this.announcer.say(
      run.failed || (stopped ? 'Drafting stopped.' : `Drafting finished. ${run.answers.size} answers are ready to check.`),
    );
  }

  /** Tries again to save answers that arrived but could not be stored. */
  protected saveAgain(): void {
    this.problem.set('');
    void this.finish(false);
  }

  protected again(): void {
    this.phase.set('choose');
    this.consent.set(false);
  }

  protected open(): void {
    void this.router.navigate(['/submit', this.id()]);
  }

  canLeave(): boolean {
    return (
      this.phase() !== 'running' ||
      window.confirm('Copilot is still drafting. If you leave, the run stops and answers that have not been saved are lost.')
    );
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.phase() === 'running' || this.phase() === 'saving') event.preventDefault();
  }
}
