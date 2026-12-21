import { Component, DOCUMENT, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage, errorStatus } from '../../core/api/api-error';
import { CopilotApi, CopilotRequestError } from '../../core/api/copilot.api';
import { EntriesApi } from '../../core/api/entries.api';
import { CopilotEvent, KeptRun, WorkingCopy } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { DetailsLoader, slotCount, slotsOf } from '../../core/dome/details';
import { DOME_SECTIONS } from '../../core/dome/fields';
import { parsePromptVersion } from '../../core/dome/prompt-version';
import {
  DraftPatch,
  RunState,
  applyEvent,
  asPatch,
  draftId,
  draftsToSave,
  fromKept,
  isOpen,
  isUntouched,
  keptDrafts,
  missingDrafts,
  newRun,
  questionState,
} from '../../core/editor/draft-answers';
import { FillOutcome, filledNames, planFill } from '../../core/editor/fill-publication';
import { RunMemory } from '../../core/editor/run-memory';
import { RunResults } from '../../core/editor/run-results';
import { RunWatch } from '../../core/editor/run-watch';
import { CopilotBanner } from '../../shared/copilot-banner';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { RunNotes } from '../../shared/run-notes';
import { Setup } from './setup';
import { Steps } from './steps';
import { StartedRun, SubmitSession } from './submit-session';

const SAVE_AFTER_MS = 1500;

type Phase = 'loading' | 'setup' | 'running' | 'saving' | 'opening' | 'stopped' | 'failed';

/**
 * Shows a draft arriving, and opens the editor when it is there. A draft that was never started
 * shows the setup here.
 */
@Component({
  selector: 'app-copilot',
  imports: [CopilotBanner, LoadError, Loading, RouterLink, RunNotes, Setup, Steps],
  providers: [RunWatch],
  templateUrl: './copilot.html',
  styleUrl: './copilot.scss',
})
export class CopilotPage {
  private readonly copilot = inject(CopilotApi);
  private readonly entries = inject(EntriesApi);
  private readonly session = inject(SubmitSession);
  private readonly results = inject(RunResults);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly memory = inject(RunMemory);
  private readonly watch = inject(RunWatch);
  private readonly document = inject(DOCUMENT);

  private readonly details = inject(DetailsLoader).load();

  readonly id = input.required<string>();
  protected readonly sections = DOME_SECTIONS;

  protected readonly working = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.entries.working(params),
  });

  protected readonly phase = signal<Phase>('loading');
  protected readonly problem = signal('');
  protected readonly run = signal<RunState>(newRun());
  protected readonly heading = computed(() => {
    switch (this.phase()) {
      case 'loading':
        return 'Your draft';
      case 'setup':
        return 'Set up your draft';
      case 'stopped':
        return 'Drafting stopped';
      case 'failed':
        return 'Drafting did not finish';
      default:
        return 'Drafting your answers';
    }
  });
  protected readonly paper = computed(() =>
    this.working.hasValue() ? this.working.value().publication.title || 'Untitled draft' : '',
  );
  private readonly kept = signal(0);
  private abort: AbortController | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> = Promise.resolve();
  /** True while this page reads a run it did not start, or whose stream was lost. */
  private following = false;
  /** True while this page reads the stream of a run it started. */
  private streaming = false;
  private ending: 'done' | 'failed' | 'cancelled' = 'done';
  protected readonly stopping = signal(false);
  protected readonly stopProblem = signal('');
  /** True for a run that ended before this page was opened, and that this page saved nothing of. */
  protected readonly endedBefore = signal(false);
  protected readonly lostFiles = signal(false);
  private readonly keptPaths = new Set<string>();

  /** A run of the details, started in an earlier version of the site, may still be shown. */
  protected readonly isDetails = computed(() => this.run().task === 'details');
  /** The mode and version of the prompts, for a run since the modes had names. */
  protected readonly prompts = computed(() => parsePromptVersion(this.run().promptVersion));
  protected readonly noun = computed(() => (this.isDetails() ? 'detail' : 'answer'));
  protected readonly draftCount = computed(() => this.run().drafts.size);
  protected readonly total = computed(() => (this.isDetails() ? this.run().total || slotCount() || 1 : 21));
  protected readonly doneCount = computed(() =>
    this.phase() === 'opening' ? this.total() : Math.min(this.total(), this.run().done),
  );

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => {
        this.abort?.abort();
        this.phase.set('loading');
        void this.open(id);
      });
    });
    effect(() => {
      const run = this.watch.run();
      if (run) untracked(() => this.readBack(run));
    });
    inject(DestroyRef).onDestroy(() => {
      this.abort?.abort();
      clearTimeout(this.saveTimer);
    });
  }

  /** A run handed over by the setup, a run from an earlier visit, the editor, or the setup. */
  private async open(id: string): Promise<void> {
    const started = this.session.take(id);
    if (started) return this.consume(started);
    const run = await this.watch.start(id);
    if (id !== this.id() || this.phase() !== 'loading') return;
    if (run?.state === 'running') return this.follow(run);
    if (run?.state === 'done') return this.toEditor();
    const copy = await firstValueFrom(this.entries.working(id)).catch(() => null);
    if (!copy || id !== this.id() || this.phase() !== 'loading') return;
    if (!isOpen(copy)) return this.toEditor();
    if (run) {
      this.run.set({ ...fromKept(run), failed: run.state === 'failed' ? 'Drafting ended early.' : '' });
      this.endedBefore.set(missingDrafts(run, copy, this.memory.handled(run.runId)).length > 0);
      this.phase.set(run.state === 'failed' ? 'failed' : 'stopped');
      return;
    }
    if (isUntouched(copy) && !copy.returned) this.phase.set('setup');
    else await this.toEditor();
  }

  protected retry(): void {
    this.working.reload();
    this.phase.set('loading');
    void this.open(this.id());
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

  /** The setup on this page has sent a run. */
  protected begin(): void {
    const started = this.session.take(this.id());
    if (started) void this.consume(started);
  }

  protected readonly icon = computed(() => {
    switch (this.phase()) {
      case 'stopped':
        return 'exclamation-circle';
      case 'failed':
        return 'exclamation-triangle';
      case 'opening':
        return 'check';
      default:
        return 'file-signature';
    }
  });

  /** Shows a run that was just sent, from the setup or from "Try again". */
  protected async consume(started: StartedRun): Promise<void> {
    this.problem.set('');
    this.run.set(newRun());
    this.watch.stop();
    this.following = false;
    this.endedBefore.set(false);
    this.stopping.set(false);
    this.stopProblem.set('');
    this.keptPaths.clear();
    this.kept.set(0);
    this.phase.set('running');
    this.streaming = true;
    this.abort = started.abort;
    this.focusProgress();
    try {
      await this.read(started.events);
    } catch (error) {
      if (this.abort.signal.aborted) return;
      // Refused before it began: nothing runs, and the server says why.
      if (error instanceof CopilotRequestError) {
        this.streaming = false;
        this.run.update((run) => ({ ...run, failed: error.message }));
        return this.finish('failed');
      }
    }
    this.streaming = false;
    // The page was left, or `cancel` is at work and will finish.
    if (this.abort.signal.aborted || this.stopping()) return;
    await this.afterStream();
  }

  private async read(events: AsyncIterable<CopilotEvent>): Promise<void> {
    let announced = 0;
    for await (const e of events) {
      this.run.update((run) => applyEvent(run, e));
      if (e.type === 'answer' || e.type === 'detail') this.scheduleSave();
      if (this.doneCount() >= announced + 7) {
        announced = this.doneCount();
        this.announcer.say(`${announced} of ${this.total()} ${this.isDetails() ? 'details' : 'questions'} done`);
      }
      if (this.run().failed) break;
    }
  }

  /** The form is gone, so reading starts at the progress. */
  private focusProgress(): void {
    setTimeout(() => {
      this.document.getElementById('progress')?.focus({ preventScroll: true });
      this.document.defaultView?.scrollTo({ top: 0 });
    });
  }

  /** The stream is over. When it broke, the run itself may still be going on. */
  private async afterStream(): Promise<void> {
    if (this.run().finished) return this.finish('done');
    if (this.run().failed) return this.finish('failed');
    const latest = await this.watch.start(this.id());
    const own = this.run().runId;
    // Without an id the stream broke before it said which run it was.
    if (latest && (own ? latest.runId === own : latest.state === 'running')) {
      if (latest.state === 'running') {
        this.following = true;
        this.readBack(latest);
        return;
      }
      this.merge(latest);
      if (latest.state !== 'failed') return this.finish(latest.state);
    }
    this.run.update((run) => ({ ...run, failed: 'Drafting ended early.' }));
    await this.finish('failed');
  }

  /** Shows a run that is still going on from an earlier visit. */
  private follow(run: KeptRun): void {
    this.run.set(newRun());
    this.keptPaths.clear();
    this.phase.set('running');
    this.following = true;
    this.readBack(run);
  }

  private merge(kept: KeptRun): void {
    const read = fromKept(kept);
    this.run.update((run) => ({
      ...run,
      runId: read.runId,
      model: read.model,
      promptVersion: read.promptVersion || run.promptVersion,
      task: read.task,
      drafts: new Map([...run.drafts, ...read.drafts]),
      publication: run.publication.length ? run.publication : read.publication,
      done: Math.max(run.done, read.done),
    }));
  }

  /** New answers of a run that this page follows. */
  private readBack(kept: KeptRun): void {
    if (!this.following || this.phase() !== 'running' || this.stopping()) return;
    this.merge(kept);
    if (kept.state === 'running') {
      this.run.update((run) => ({ ...run, stage: 'DOME Copilot is still drafting', failed: '' }));
      if (keptDrafts(kept).length) this.scheduleSave();
      return;
    }
    this.following = false;
    if (kept.state === 'failed') {
      this.run.update((run) => ({ ...run, failed: 'Drafting ended early.' }));
    }
    void this.finish(kept.state);
  }

  /** Stops the run on the server, then keeps what it had drafted by then. */
  protected async cancel(): Promise<void> {
    this.stopping.set(true);
    this.problem.set('');
    try {
      await firstValueFrom(this.copilot.cancel());
    } catch (error) {
      this.stopping.set(false);
      this.stopProblem.set(errorMessage(error));
      // The stream may have ended while this waited.
      if (!this.streaming && !this.following) await this.afterStream();
      return;
    }
    this.stopProblem.set('');
    this.abort?.abort();
    this.following = false;
    await this.watch.refresh();
    const latest = this.watch.run();
    this.watch.stop();
    const own = this.run().runId;
    const isThis = own ? latest?.runId === own : latest?.state === 'running' || latest?.state === 'cancelled';
    if (latest && isThis) this.merge(latest);
    await this.finish('cancelled');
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
        const run = this.run();
        await this.saveDrafted(run.runId, (latest) => {
          const { drafts, kept } = draftsToSave(run, latest, this.memory.handled(run.runId));
          for (const path of kept) this.keptPaths.add(path);
          this.kept.set(this.keptPaths.size);
          return drafts;
        });
      }));
  }

  /** Picks from the newest copy and saves. When someone saved in between, it picks once more. */
  private async saveDrafted(runId: string, pick: (copy: WorkingCopy) => DraftPatch[]): Promise<number> {
    for (let attempt = 0; ; attempt++) {
      const latest = await firstValueFrom(this.entries.working(this.id()));
      const drafts = isOpen(latest) ? pick(latest) : [];
      if (!drafts.length) return 0;
      try {
        await firstValueFrom(this.entries.save(this.id(), { rev: latest.rev, ...asPatch(drafts) }));
        this.memory.remember(runId, drafts.map(draftId));
        return drafts.length;
      } catch (error) {
        if (errorStatus(error) !== 409 || attempt) throw error;
      }
    }
  }

  private async finish(state: 'done' | 'failed' | 'cancelled'): Promise<void> {
    const run = this.run();
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.ending = state;
    if (run.drafts.size) {
      this.phase.set('saving');
      try {
        await this.saveArrived();
      } catch (error) {
        this.problem.set(errorMessage(error));
        this.phase.set('failed');
        return;
      }
    }
    const filled = await this.fillPublication().catch((): FillOutcome => ({ filled: [], unsure: null }));
    // Told where the answers are checked.
    this.results.put(this.id(), {
      ...filled,
      notMachineLearning: run.notMachineLearning,
      problems: run.problems,
      kept: this.kept(),
      noun: this.noun(),
    });
    if (state === 'done') {
      this.session.clear();
      return this.toEditor();
    }
    this.phase.set(state === 'cancelled' ? 'stopped' : 'failed');
    this.announcer.say(
      state === 'cancelled'
        ? `Drafting stopped. The ${this.noun()}s so far are saved.`
        : run.failed,
    );
    this.focusProgress();
  }

  /** The human check. The progress page is not kept in the history, so "back" does not return to it. */
  protected async toEditor(): Promise<void> {
    this.phase.set('opening');
    await this.router.navigate(['/submit', this.id()], { replaceUrl: true });
  }

  /** Fills empty publication fields. A fault here costs nothing: the person can type them. */
  private async fillPublication(): Promise<FillOutcome> {
    const found = this.run().publication;
    if (!found.length) return { filled: [], unsure: null };
    const latest = await firstValueFrom(this.entries.working(this.id()));
    if (!isOpen(latest)) return { filled: [], unsure: null };
    const { fill, unsure } = await planFill(found, latest.publication, (identifier) =>
      firstValueFrom(this.entries.resolve(identifier)).catch(() => null),
    );
    if (Object.keys(fill).length) {
      await firstValueFrom(this.entries.save(this.id(), { rev: latest.rev, publication: fill }));
    }
    return { filled: filledNames(fill), unsure };
  }

  /** Tries again to save answers that arrived but could not be stored. */
  protected saveAgain(): void {
    this.problem.set('');
    void this.finish(this.ending);
  }

  /** The paper itself was the trouble, so another one is the first thing to offer. */
  protected readonly wrongPaper = computed(() => !!this.run().notMachineLearning && !this.draftCount());

  /**
   * Back to the first step with the model as it was. A draft that knows nothing of the paper is used
   * again. One that does stays in My entries, so that two papers never mix in one entry.
   */
  protected async useAnotherPaper(): Promise<void> {
    const copy = await firstValueFrom(this.entries.working(this.id())).catch(() => null);
    const { title, doi, pmid, pmcid } = copy?.publication ?? {};
    const blank = !!copy && isOpen(copy) && isUntouched(copy) && !title && !doi && !pmid && !pmcid;
    const here = this.session.entryId() === this.id();
    if (!here) this.session.clear();
    this.session.changePaper(blank ? this.id() : '');
    if (!blank) return void (await this.router.navigate(['/submit']));
    this.lostFiles.set(false);
    this.working.reload();
    this.phase.set('setup');
    setTimeout(() => {
      this.document.getElementById('h-paper')?.scrollIntoView();
      this.document.getElementById('pdf')?.focus({ preventScroll: true });
    });
  }

  /**
   * Starts once more with the same files and model. A key is never kept, and files are lost with the
   * page, so then the setup opens with what is known.
   */
  protected again(): void {
    const here = this.session.entryId() === this.id();
    const model = here ? this.session.model() : null;
    const pdfs = here ? this.session.pdfs() : [];
    const fullText = here && !!this.session.resolved()?.fullText;
    if (!model || model.choice === 'own' || (!pdfs.length && !fullText)) {
      this.lostFiles.set(!pdfs.length);
      this.phase.set('setup');
      setTimeout(() => this.document.getElementById('h-paper')?.scrollIntoView());
      return;
    }
    const abort = new AbortController();
    const events = this.copilot.run(
      {
        entryId: this.id(),
        task: 'answers',
        choice: model.choice,
        consentVersion: model.consentVersion,
        pdfs,
        useOpenFullText: !pdfs.length,
      },
      abort.signal,
    );
    void this.consume({ entryId: this.id(), events, abort });
  }

  /** How many details of one answer were drafted. */
  protected detailState(path: string): { text: string; tone: string } {
    const slots = slotsOf(path);
    const drafted = slots.filter((slot) => this.run().drafts.has(slot.id)).length;
    if (drafted) return { text: `${drafted} of ${slots.length} details drafted`, tone: 'is-done' };
    return { text: this.phase() === 'running' ? 'Waiting' : 'No detail drafted', tone: '' };
  }
}
