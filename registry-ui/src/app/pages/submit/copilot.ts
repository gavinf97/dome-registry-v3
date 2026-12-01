import { Component, DOCUMENT, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage, errorStatus } from '../../core/api/api-error';
import { CopilotApi, CopilotRequestError } from '../../core/api/copilot.api';
import { EntriesApi } from '../../core/api/entries.api';
import { Announcer } from '../../core/announcer';
import { DetailsLoader, isDetail, slotCount, slotsOf } from '../../core/dome/details';
import { DOME_SECTIONS } from '../../core/dome/fields';
import { checked, val } from '../../core/dom';
import {
  DraftPatch,
  RunState,
  applyEvent,
  asPatch,
  draftId,
  draftsToSave,
  fromKept,
  keptDrafts,
  missingDrafts,
  newRun,
  questionState,
} from '../../core/editor/draft-answers';
import { RunMemory } from '../../core/editor/run-memory';
import { RunWatch } from '../../core/editor/run-watch';
import { KeptRun, WorkingCopy } from '../../core/api/types';
import { KeptAnswers } from '../../shared/kept-answers';
import { CopilotBanner } from '../../shared/copilot-banner';
import { CopilotMark } from '../../shared/copilot-mark';
import { LoadError } from '../../shared/load-error';
import { InfoTip } from '../../shared/info-tip';
import { Loading } from '../../shared/loading';
import { Fill, Plan, planFill } from '../../core/editor/fill-publication';
import { PUBLICATION_LABELS } from '../../core/dome/fields';
import { RunNotes } from '../../shared/run-notes';
import { PdfPicker } from './pdf-picker';
import { Steps } from './steps';
import { SubmitSession } from './submit-session';

const SAVE_AFTER_MS = 1500;
/** The same pattern as in the API. */
const MODEL_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,98}[A-Za-z0-9])?$/;

type Phase = 'choose' | 'running' | 'saving' | 'finished' | 'stopped' | 'failed';

/** Steps 2 and 3. Chooses a model, says where the paper goes, and shows the draft arriving. */
@Component({
  selector: 'app-copilot',
  imports: [
    CopilotBanner,
    CopilotMark,
    InfoTip,
    KeptAnswers,
    LoadError,
    Loading,
    PdfPicker,
    RouterLink,
    RunNotes,
    Steps,
  ],
  providers: [RunWatch],
  templateUrl: './copilot.html',
  styleUrl: './copilot.scss',
})
export class CopilotPage {
  private readonly copilot = inject(CopilotApi);
  private readonly entries = inject(EntriesApi);
  private readonly session = inject(SubmitSession);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly memory = inject(RunMemory);
  private readonly watch = inject(RunWatch);
  private readonly document = inject(DOCUMENT);

  private readonly details = inject(DetailsLoader).load();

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
  protected readonly heading = computed(() => {
    switch (this.phase()) {
      case 'choose':
        return 'Set up your draft';
      case 'finished':
        return 'Your draft is ready to check';
      case 'stopped':
      case 'failed':
        return 'Your draft';
      default:
        return 'Drafting your answers';
    }
  });
  protected readonly kept = signal(0);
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
  protected readonly adding = signal(false);
  protected readonly addProblem = signal('');
  protected readonly added = signal(0);
  /** Publication fields that were empty and were filled from the paper. */
  protected readonly filled = signal<string[]>([]);
  protected readonly unsure = signal<Plan['unsure']>(null);
  private readonly keptPaths = new Set<string>();

  protected readonly resolved = computed(() =>
    this.session.entryId() === this.id() ? this.session.resolved() : this.found(),
  );
  private readonly found = signal<ReturnType<SubmitSession['resolved']>>(null);

  protected readonly own = computed(() =>
    this.options.hasValue()
      ? (this.options.value().ownModel.presets.find((o) => o.id === this.provider()) ?? this.options.value().ownModel.presets[0])
      : undefined,
  );
  protected readonly modelReady = computed(() => MODEL_ID.test(this.model().trim()));
  protected readonly modelProblem = computed(() =>
    this.model().trim() && !this.modelReady() ? 'Write only the model name, without spaces or slashes.' : '',
  );
  protected readonly hasSource = computed(() => this.pdfs().length > 0 || this.useFullText());
  /** What is still needed before a run can start, in words. */
  protected readonly missing = computed(() => {
    const missing: string[] = [];
    if (!this.hasSource()) missing.push(this.resolved()?.fullText ? 'add a PDF or use the open full text' : 'add a PDF');
    if (!this.choice()) missing.push('choose a model');
    if (this.choice() === 'own' && !this.modelReady()) missing.push('give the model name');
    if (this.choice() === 'own' && !this.key().trim()) missing.push('give your API key');
    if (!this.consent()) missing.push('agree to send the text');
    return missing;
  });
  protected readonly canStart = computed(() => this.missing().length === 0);
  /** A run of the details, started in an earlier version of the site, may still be shown. */
  protected readonly isDetails = computed(() => this.phase() !== 'choose' && this.run().task === 'details');
  protected readonly noun = computed(() => (this.isDetails() ? 'detail' : 'answer'));
  protected readonly draftCount = computed(() => this.run().drafts.size);
  protected readonly total = computed(() =>
    this.isDetails() ? this.run().total || slotCount() || 1 : 21,
  );
  protected readonly doneCount = computed(() =>
    this.phase() === 'finished' ? this.total() : Math.min(this.total(), this.run().done),
  );
  protected readonly missingCount = computed(
    () => [...this.run().drafts.values()].filter((a) => a.quote === null).length,
  );

  /** Answers of an ended run that are not in the entry and were not cleared. */
  protected readonly offer = computed<DraftPatch[]>(() => {
    const run = this.watch.run();
    if (!run || run.state === 'running' || this.memory.isPutOff(run.runId)) return [];
    if (!this.working.hasValue() || !isOpen(this.working.value())) return [];
    return missingDrafts(run, this.working.value(), this.memory.handled(run.runId));
  });

  constructor() {
    // A run may still be going on from an earlier visit.
    effect(() => {
      const id = this.id();
      untracked(() => void this.watch.start(id).then((run) => this.resume(run)));
    });
    effect(() => {
      const run = this.watch.run();
      if (run) untracked(() => this.readBack(run));
    });
    effect(() => {
      const run = this.watch.run();
      if (run && this.working.hasValue()) {
        const copy = this.working.value();
        untracked(() => this.memory.note(run, copy));
      }
    });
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

  protected readonly hasAnswers = computed(
    () =>
      this.working.hasValue() &&
      Object.entries(this.working.value().provenance).some(([id, a]) => !isDetail(id) && a.source === 'copilot'),
  );
  /** True after the person asked for a second draft. */
  protected readonly redo = signal(false);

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
    this.watch.stop();
    this.following = false;
    this.added.set(0);
    this.stopping.set(false);
    this.keptPaths.clear();
    this.kept.set(0);
    this.filled.set([]);
    this.unsure.set(null);
    this.phase.set('running');
    this.streaming = true;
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
          task: 'answers',
          choice: own ? own.id : 'default',
          model: own ? this.model().trim() : undefined,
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
        if (e.type === 'answer' || e.type === 'detail') this.scheduleSave();
        if (this.doneCount() >= announced + 7) {
          announced = this.doneCount();
          this.announcer.say(`${announced} of ${this.total()} ${this.isDetails() ? 'details' : 'questions'} done`);
        }
        if (this.run().failed) break;
      }
    } catch (error) {
      if (this.abort.signal.aborted) return;
      // Refused before it began: nothing runs, and the server says why.
      if (error instanceof CopilotRequestError) {
        this.run.update((run) => ({ ...run, failed: error.message }));
        return this.finish('failed');
      }
    }
    this.streaming = false;
    // The page was left, or `cancel` is at work and will finish.
    if (this.abort.signal.aborted || this.stopping()) return;
    await this.afterStream();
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

  /** On opening the page: shows a run that is still going on. */
  private resume(run: KeptRun | null): void {
    if (run?.state !== 'running' || this.phase() !== 'choose') return;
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

  protected async addKept(): Promise<void> {
    const run = this.watch.run();
    if (!run) return;
    this.adding.set(true);
    this.addProblem.set('');
    try {
      const count = await this.saveDrafted(run.runId, (latest) =>
        missingDrafts(run, latest, this.memory.handled(run.runId)),
      );
      this.added.set(count);
      this.working.reload();
      this.announcer.say(`${count} ${run.task} added`);
    } catch (error) {
      this.addProblem.set(errorMessage(error));
    } finally {
      this.adding.set(false);
    }
  }

  protected notNow(): void {
    const run = this.watch.run();
    if (run) this.memory.later(run.runId);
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
    await this.fillPublication().catch(() => undefined);
    this.session.clear();
    this.phase.set(state === 'done' ? 'finished' : state === 'cancelled' ? 'stopped' : 'failed');
    this.announcer.say(
      state === 'done'
        ? `Drafting finished. ${run.drafts.size} ${run.task} are ready to check.`
        : state === 'cancelled'
          ? `Drafting stopped. The ${run.task} so far are saved.`
          : run.failed,
    );
  }

  /** Fills empty publication fields. A fault here costs nothing: the person can type them. */
  private async fillPublication(): Promise<void> {
    const found = this.run().publication;
    if (!found.length) return;
    const latest = await firstValueFrom(this.entries.working(this.id()));
    if (!isOpen(latest)) return;
    const { fill, unsure } = await planFill(found, latest.publication, (identifier) =>
      firstValueFrom(this.entries.resolve(identifier)).catch(() => null),
    );
    if (Object.keys(fill).length) {
      await firstValueFrom(this.entries.save(this.id(), { rev: latest.rev, publication: fill }));
      this.filled.set(Object.keys(fill).map((key) => PUBLICATION_LABELS[key] ?? key));
    }
    this.unsure.set(unsure);
  }

  protected async useUnsure(): Promise<void> {
    const id = this.unsure();
    if (!id) return;
    this.problem.set('');
    try {
      const latest = await firstValueFrom(this.entries.working(this.id()));
      const fill: Fill = { [id.field]: id.value };
      await firstValueFrom(this.entries.save(this.id(), { rev: latest.rev, publication: fill }));
      this.filled.update((list) => [...list, PUBLICATION_LABELS[id.field] ?? id.field]);
      this.unsure.set(null);
    } catch (error) {
      this.problem.set(errorMessage(error));
    }
  }

  /** Tries again to save answers that arrived but could not be stored. */
  protected saveAgain(): void {
    this.problem.set('');
    void this.finish(this.ending);
  }

  protected again(): void {
    this.redo.set(true);
    this.phase.set('choose');
    this.consent.set(false);
    void this.watch.start(this.id());
  }

  /** How many details of one answer were drafted. */
  protected detailState(path: string): { text: string; tone: string } {
    const slots = slotsOf(path);
    const drafted = slots.filter((slot) => this.run().drafts.has(slot.id)).length;
    if (drafted) return { text: `${drafted} of ${slots.length} details drafted`, tone: 'is-done' };
    return { text: this.phase() === 'running' ? 'Waiting' : 'No detail drafted', tone: '' };
  }

  protected readonly watchedNoun = computed(() => (this.watch.run()?.task === 'details' ? 'detail' : 'answer'));

  protected open(): void {
    void this.router.navigate(['/submit', this.id()]);
  }
}

/** A copy that is with the reviewers is not changed. */
function isOpen(copy: WorkingCopy): boolean {
  return copy.state !== 'submitted' && !!copy.can['entry.edit'];
}
