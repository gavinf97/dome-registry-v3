import { DatePipe } from '@angular/common';
import { Component, DestroyRef, DOCUMENT, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorBody, errorMessage, errorStatus, StaleInfo } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { Answer, KeptRun, Problem, WorkingCopy } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { HasUnsavedWork } from '../../core/auth/guards';
import { NameAsked } from '../../core/auth/name-asked';
import { DOME_FIELDS, DOME_SECTIONS, DomeField, normalisePath, pathLabel } from '../../core/dome/fields';
import { DetailsLoader, LineProblem, isDetail } from '../../core/dome/details';
import { isDrafted, plural, sourceLabel } from '../../core/dome/labels';
import { checked, val } from '../../core/dom';
import {
  Conflict,
  FieldStatus,
  LocalEdit,
  PublicationKey,
  buildPatch,
  fieldStatus,
  findConflicts,
  readDetail,
  savedValue,
  settle,
  unaccepted,
  unreadable,
  yearIncomplete,
} from '../../core/editor/editor-state';
import { RegistryTitle } from '../../core/title.strategy';
import { DetailFields } from '../../shared/detail-fields';
import { DiffText } from '../../shared/diff-text';
import { Evidence } from '../../shared/evidence';
import { SourceLine } from '../../shared/source-line';
import { CopilotCard } from '../../shared/copilot-card';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { DraftPatch, asPatch, draftId, draftsToSave, fromKept, keptDrafts, missingDrafts } from '../../core/editor/draft-answers';
import { filledNames, planFill } from '../../core/editor/fill-publication';
import { RunMemory } from '../../core/editor/run-memory';
import { RunResult, RunResults, hasNotes } from '../../core/editor/run-results';
import { RunWatch } from '../../core/editor/run-watch';
import { InfoTip } from '../../shared/info-tip';
import { KeptAnswers } from '../../shared/kept-answers';
import { RunNotes } from '../../shared/run-notes';
import { PageBand } from '../../shared/page-band';
import { NameChoice } from '../../shared/name-choice';
import { ReasonDialog } from '../../shared/reason-dialog';
import { ScoreBar } from '../../shared/score-bar';
import { StateTag } from '../../shared/state-tag';
import { DuplicateNotice } from './duplicate-notice';
import { JournalRequestForm } from './journal-request';
import { Steps } from './steps';

type SaveState = 'saved' | 'held' | 'waiting' | 'saving' | 'failed' | 'conflict';

const SAVE_AFTER_MS = 1500;
const PUBLICATION_ROWS: { key: PublicationKey; label: string; wide: boolean }[] = [
  { key: 'title', label: 'Title', wide: true },
  { key: 'authors', label: 'Authors', wide: true },
  { key: 'year', label: 'Year', wide: false },
  { key: 'doi', label: 'DOI (optional)', wide: false },
  { key: 'pmid', label: 'PubMed ID (optional)', wide: false },
  { key: 'pmcid', label: 'PubMed Central ID (optional)', wide: false },
];

/** Checking, sending, and every later edit. One form for drafted and hand-written answers. */
@Component({
  selector: 'app-editor',
  imports: [
    InfoTip, CopilotCard,
    DatePipe,
    DetailFields,
    DiffText,
    DuplicateNotice,
    Evidence,
    JournalRequestForm,
    KeptAnswers,
    LoadError,
    Loading,
    NameChoice,
    PageBand,
    ReasonDialog,
    RouterLink,
    RunNotes,
    ScoreBar,
    SourceLine,
    StateTag,
    Steps,
  ],
  templateUrl: './editor.html',
  styleUrl: './editor.scss',
  providers: [RunWatch],
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class Editor implements HasUnsavedWork {
  private readonly api = inject(EntriesApi);
  private readonly memory = inject(RunMemory);
  private readonly watch = inject(RunWatch);
  private readonly results = inject(RunResults);
  private readonly nameAsked = inject(NameAsked);
  private readonly announcer = inject(Announcer);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly title = inject(RegistryTitle);
  private readonly dialog = viewChild.required(ReasonDialog);

  private readonly details = inject(DetailsLoader);

  readonly id = input.required<string>();

  protected readonly sections = DOME_SECTIONS;
  protected readonly publicationRows = PUBLICATION_ROWS;
  protected readonly val = val;
  protected readonly label = pathLabel;
  protected readonly plural = plural;
  protected readonly sourceLabel = sourceLabel;

  protected readonly copy = signal<WorkingCopy | null>(null);
  protected readonly loadError = signal<unknown>(null);
  protected readonly edits = signal<ReadonlyMap<string, LocalEdit>>(new Map());
  protected readonly changeNote = signal('');
  protected readonly saveState = signal<SaveState>('saved');
  protected readonly savedAt = signal<Date | null>(null);
  protected readonly saveProblem = signal('');
  protected readonly conflicts = signal<Conflict[]>([]);
  protected readonly staleBy = signal<StaleInfo | null>(null);
  protected readonly submitProblems = signal<Problem[]>([]);
  protected readonly submitError = signal('');
  /** The sender says they are an author. Asked only when the paper has another entry. */
  protected readonly isAuthor = signal(false);
  protected readonly checked = checked;
  protected readonly submitting = signal(false);
  protected readonly sent = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Asked once, before the first submission, because names are hidden by default. */
  protected readonly askName = this.nameAsked.pending;
  protected readonly canEdit = computed(() => !!this.copy()?.can['entry.edit']);
  /** Waiting for review: the text is fixed until the author takes it back. */
  protected readonly locked = computed(
    () => !this.canEdit() || this.copy()?.state === 'submitted',
  );
  protected readonly hasDrafted = computed(() =>
    Object.values(this.copy()?.provenance ?? {}).some((a) => a.source === 'copilot' || a.source === 'agent_skill'),
  );
  protected readonly waiting = computed(() => {
    const copy = this.copy();
    return copy ? unaccepted(copy, this.edits()) : [];
  });
  protected readonly problems = computed<Problem[]>(() => {
    const fromServer = this.submitProblems().length ? this.submitProblems() : (this.copy()?.problems ?? []);
    return fromServer;
  });
  protected readonly needsNote = computed(() => (this.copy()?.publishedVersion ?? 0) > 0);
  /** Sent back by a reviewer, with what to change. */
  protected readonly returned = computed(() => (this.copy()?.state === 'draft' ? this.copy()?.returned : undefined));
  /** The message that came with the return is not repeated. */
  protected readonly ownerMessages = computed(() => {
    const back = this.returned();
    return (this.copy()?.messages ?? []).filter(
      (m) => m.audience === 'owner' && !(back && m.text === back.text && m.from.id === back.from.id),
    );
  });
  protected readonly saveText = computed(() => {
    switch (this.saveState()) {
      case 'waiting':
        return 'Changes not saved yet';
      case 'saving':
        return 'Saving';
      case 'failed':
        return 'Not saved';
      case 'held':
        return 'Saved, except for a detail that needs a correction';
      case 'conflict':
        return 'Not saved, compare the two versions';
      default:
        return this.savedAt() ? 'Saved' : 'All changes saved';
    }
  });

  /** A Copilot run that goes on while this page is open. */
  protected readonly drafting = computed(() => {
    const run = this.watch.run();
    return run?.state === 'running' && !this.locked() ? run : null;
  });
  /** An ended run whose notes the person should see while checking its answers. */
  protected readonly notesRun = computed(() => {
    const run = this.watch.run();
    return run && run.state !== 'running' && !this.locked() ? run : null;
  });
  /** Answers of an ended run that are not in the entry and were not cleared. */
  protected readonly offer = computed<DraftPatch[]>(() => {
    const run = this.watch.run();
    const copy = this.copy();
    if (!run || !copy || run.state === 'running' || this.locked() || this.memory.isPutOff(run.runId)) return [];
    return this.withoutMine(missingDrafts(run, copy, this.memory.handled(run.runId)));
  });
  /** "answer" or "detail", for the texts about a run. */
  protected readonly offerNoun = computed(() => (this.watch.run()?.task === 'details' ? 'detail' : 'answer'));
  protected readonly draftedSoFar = computed(() => {
    const run = this.drafting();
    return run ? keptDrafts(run).length : 0;
  });
  /** What a run had to tell. Shown until the page is left. */
  protected readonly told = signal<RunResult | null>(null);
  /** True after a run ended early while this page was open. */
  protected readonly endedEarly = signal(false);
  protected readonly hasDetailDrafts = computed(() =>
    Object.entries(this.copy()?.provenance ?? {}).some(([id, a]) => isDetail(id) && isDrafted(a)),
  );
  protected readonly adding = signal(false);
  protected readonly addProblem = signal('');
  private wasDrafting = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.loadAll(id));
    });
    effect(() => {
      const run = this.watch.run();
      const copy = this.copy();
      if (run && copy) untracked(() => this.memory.note(run, copy));
    });
    // Answers that arrive while the person works here go into the entry, as on the Copilot page.
    effect(() => {
      const run = this.watch.run();
      if (!run) return;
      untracked(() => {
        if (run.state === 'running' || this.wasDrafting) void this.addArrived();
        if (this.wasDrafting && run.state !== 'running') {
          this.endedEarly.set(run.state === 'failed');
          this.announcer.say(run.state === 'failed' ? 'DOME Copilot ended early.' : 'DOME Copilot has finished drafting.');
          void this.fillFrom(run);
        }
        this.wasDrafting = run.state === 'running';
      });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  private async loadAll(id: string): Promise<void> {
    void this.details.load();
    await this.load(id);
    const result = this.results.take(id);
    if (result && this.copy()) this.tell(result);
    if (this.canEdit()) await this.watch.start(id);
  }

  /** The notes of a run that ended on the page before, read out once. */
  private tell(result: RunResult): void {
    if (hasNotes(result)) this.told.set(result);
    const left = this.waiting().length;
    this.announcer.say(
      [
        left ? `${plural(left, result.noun)} to check.` : 'The draft is ready.',
        result.filled.length ? `Filled in from the paper: ${result.filled.join(', ')}.` : '',
        result.unsure ? `The identifier ${result.unsure.value} could not be confirmed.` : '',
        result.notMachineLearning ? 'This may not be a machine learning methods paper.' : '',
        ...result.problems,
      ]
        .filter(Boolean)
        .join(' '),
    );
  }

  /** Empty fields of the paper, from a run that ended while the person was elsewhere. */
  private async fillFrom(run: { publication?: KeptRun['publication']; task: KeptRun['task'] }): Promise<void> {
    if (!run.publication?.length) return;
    try {
      const copy = this.copy();
      if (!copy || this.locked()) return;
      const { fill, unsure } = await planFill(run.publication, copy.publication, (identifier) =>
        firstValueFrom(this.api.resolve(identifier)).catch(() => null),
      );
      for (const [key, value] of Object.entries(fill)) {
        const path = `publication/${key}`;
        if (!this.value(path).trim()) this.setEdit(path, { value });
      }
      await this.save();
      const filled = filledNames(fill);
      if (filled.length || unsure)
        this.tell({ filled, unsure, notMachineLearning: '', problems: [], kept: 0, noun: run.task === 'details' ? 'detail' : 'answer' });
    } catch {
      // Costs nothing: the person can type them.
    }
  }

  /** Puts an identifier that could not be confirmed into its field. */
  protected useUnsure(): void {
    const told = this.told();
    if (!told?.unsure) return;
    const { field, value } = told.unsure;
    this.told.set({ ...told, unsure: null });
    this.setEdit(`publication/${field}`, { value });
    void this.save();
    this.focus(`field-publication/${field}`);
    this.announcer.say(`${pathLabel(`publication/${field}`)} added`);
  }

  protected async load(id = this.id()): Promise<void> {
    this.loadError.set(null);
    try {
      const copy = await firstValueFrom(this.api.working(id));
      this.copy.set(copy);
      this.changeNote.set(copy.changeNote);
      this.title.set(copy.publication.title ? `Edit: ${copy.publication.title}` : 'Edit entry');
    } catch (error) {
      this.loadError.set(error);
    }
  }

  protected value(path: string): string {
    const copy = this.copy();
    return this.edits().get(path)?.value ?? (copy ? savedValue(copy, path) : '');
  }

  protected answer(path: string): Answer | undefined {
    return this.copy()?.provenance[path];
  }

  protected status(path: string) {
    return fieldStatus(this.answer(path), this.value(path), this.edits().get(path));
  }

  protected sectionDone(key: string): number {
    return this.copy()?.score.sections[key]?.done ?? 0;
  }

  protected problemFor(path: string): string {
    if (path === 'publication/year' && yearIncomplete(this.edits())) return 'Write the year with four digits.';
    return this.problems().find((p) => normalisePath(p.path) === path)?.message ?? '';
  }

  protected edit(path: string, value: string): void {
    const accepted = this.edits().get(path)?.accepted;
    this.setEdit(path, accepted === undefined ? { value } : { value, accepted });
  }

  /** Why a typed detail is not saved, with the line it is about. */
  protected readonly detailProblems = (id: string): LineProblem[] => {
    const edit = this.edits().get(id);
    const here = edit ? (readDetail(id, edit.value)?.problems ?? []) : [];
    if (here.length) return here;
    const there = this.problems().find((p) => normalisePath(p.path) === id);
    return there ? [{ text: there.message }] : [];
  };
  protected readonly detailValue = (id: string): string => this.value(id);
  protected readonly detailAnswer = (id: string): Answer | undefined => this.answer(id);
  protected readonly detailStatus = (id: string): FieldStatus => this.status(id);

  /** Leaving a detail shows the form the server keeps it in. */
  protected leaveDetail(): void {
    this.dropStored();
    void this.save();
  }

  private dropStored(): void {
    if ([...this.edits().values()].some((edit) => edit.stored)) {
      this.edits.set(new Map([...this.edits()].filter(([, edit]) => !edit.stored)));
    }
  }

  private heldBack(): boolean {
    return unreadable(this.edits()).length > 0;
  }

  protected acceptDetail(id: string): void {
    this.setEdit(id, { value: this.value(id), accepted: true });
    this.announcer.say(`${pathLabel(id)} accepted. ${this.leftToCheck()}`);
  }

  protected clearDetail(id: string): void {
    this.setEdit(id, { value: '' });
    this.announcer.say(`${pathLabel(id)} cleared`);
  }

  protected undoDetail(id: string): void {
    const copy = this.copy();
    if (copy) this.setEdit(id, { value: savedValue(copy, id), accepted: false });
  }

  /** "Accept" says the person has checked the answer, with or without changing it. */
  protected accept(field: DomeField): void {
    this.setEdit(field.path, { value: this.value(field.path), accepted: true });
    this.announcer.say(`${field.label} accepted. ${this.leftToCheck()}`);
  }

  protected clear(field: DomeField): void {
    this.setEdit(field.path, { value: '' });
    this.focus(`field-${field.path}`);
    this.announcer.say(`${field.label} cleared`);
  }

  protected undo(field: DomeField): void {
    const copy = this.copy();
    if (!copy) return;
    this.setEdit(field.path, { value: savedValue(copy, field.path), accepted: false });
  }

  protected setNote(value: string): void {
    this.changeNote.set(value);
    this.schedule();
  }

  private leftToCheck(): string {
    return `${this.waiting().length} left to check.`;
  }

  private setEdit(path: string, edit: LocalEdit): void {
    this.edits.set(new Map(this.edits()).set(path, edit));
    this.schedule();
  }

  private schedule(): void {
    if (this.saveState() !== 'conflict') this.saveState.set('waiting');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), SAVE_AFTER_MS);
  }

  /** Saves go one at a time, so that two never use the same rev. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work, work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Never an answer for a field with unsaved text in it. */
  private withoutMine(drafts: DraftPatch[]): DraftPatch[] {
    return drafts.filter((draft) => !this.edits().get(draftId(draft))?.value.trim());
  }

  private async addArrived(): Promise<void> {
    try {
      await this.addDrafted((copy) => {
        const run = this.watch.run();
        return run ? draftsToSave(fromKept(run), copy, this.memory.handled(run.runId)).drafts : [];
      });
    } catch {
      // Not shown. The answers are kept, and they are tried again or offered later.
    }
  }

  protected async addKept(): Promise<void> {
    this.adding.set(true);
    this.addProblem.set('');
    try {
      const count = await this.addDrafted((copy) => {
        const run = this.watch.run();
        return run ? missingDrafts(run, copy, this.memory.handled(run.runId)) : [];
      });
      this.announcer.say(`${plural(count, this.offerNoun())} added. Check each one.`);
      const run = this.watch.run();
      if (run) await this.fillFrom(run);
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

  /** Puts drafted answers into the entry. When someone saved in between, it picks once more. */
  private addDrafted(pick: (copy: WorkingCopy) => DraftPatch[]): Promise<number> {
    return this.exclusive(async () => {
      for (let attempt = 0; ; attempt++) {
        const copy = this.copy();
        const runId = this.watch.run()?.runId ?? '';
        if (!copy || this.locked() || this.saveState() === 'conflict') return 0;
        const drafts = this.withoutMine(pick(copy));
        if (!drafts.length) return 0;
        try {
          const next = await firstValueFrom(this.api.save(copy.id, { rev: copy.rev, ...asPatch(drafts) }));
          this.memory.remember(runId, drafts.map(draftId));
          this.copy.set(next);
          return drafts.length;
        } catch (error) {
          if (errorStatus(error) !== 409 || attempt) throw error;
          await this.stale(copy, error);
        }
      }
    });
  }

  /** Returns true when the server holds everything on the page. */
  protected save(): Promise<boolean> {
    clearTimeout(this.timer);
    return this.exclusive(() => this.saveNow());
  }

  /** The page saves by itself. The button answers even when nothing is left to save. */
  protected async saveDraft(): Promise<void> {
    if (!(await this.save()) || this.saveState() !== 'saved') return;
    this.savedAt.set(new Date());
    this.announcer.say('Draft saved');
  }

  private async saveNow(): Promise<boolean> {
    const copy = this.copy();
    if (!copy || this.saveState() === 'conflict') return false;
    const before = this.edits();
    const patch = buildPatch(copy, before, this.changeNote());
    if (!patch) {
      this.saveState.set(this.heldBack() ? 'held' : 'saved');
      return true;
    }
    this.saveState.set('saving');
    this.saveProblem.set('');
    try {
      const next = await firstValueFrom(this.api.save(copy.id, patch));
      this.copy.set(next);
      this.edits.set(settle(patch, next, this.edits(), before));
      this.submitProblems.set([]);
      this.savedAt.set(new Date());
      if (buildPatch(next, this.edits(), this.changeNote())) {
        this.schedule();
        return false;
      }
      this.saveState.set(this.heldBack() ? 'held' : 'saved');
      return true;
    } catch (error) {
      if (errorStatus(error) === 409) await this.stale(copy, error);
      else {
        const problems = errorBody<{ problems: Problem[] }>(error).problems ?? [];
        if (problems.length) this.submitProblems.set(problems);
        this.saveState.set('failed');
        this.saveProblem.set([errorMessage(error), ...problems.map((p) => p.message)].join(' '));
      }
      return false;
    }
  }

  /** Someone else saved. Keep every word typed here, and ask only about fields both changed. */
  private async stale(base: WorkingCopy, error: unknown): Promise<void> {
    try {
      const latest = await firstValueFrom(this.api.working(base.id));
      const conflicts = findConflicts(base, latest, this.edits());
      this.copy.set(latest);
      this.dropStored();
      if (!conflicts.length) {
        this.saveState.set('waiting');
        this.announcer.say('Someone else saved other fields. Their changes are now shown.');
        this.schedule();
        return;
      }
      this.staleBy.set(errorBody<{ current: StaleInfo }>(error).current ?? null);
      this.conflicts.set(conflicts);
      this.saveState.set('conflict');
      this.announcer.say('Your changes were not saved because someone else saved this entry. Your text is still here.');
      setTimeout(() => this.focus('conflict'));
    } catch {
      this.saveState.set('failed');
      this.saveProblem.set(errorMessage(error));
    }
  }

  protected resolve(conflict: Conflict, keep: 'mine' | 'theirs'): void {
    if (keep === 'theirs') {
      const edits = new Map(this.edits());
      edits.delete(conflict.path);
      this.edits.set(edits);
    }
    const left = this.conflicts().filter((c) => c !== conflict);
    this.conflicts.set(left);
    if (!left.length) {
      this.saveState.set('waiting');
      this.staleBy.set(null);
      void this.save();
    }
  }

  protected async submit(): Promise<void> {
    this.submitError.set('');
    if (this.waiting().length) {
      this.goTo(this.waiting()[0]);
      return;
    }
    const [toCorrect] = unreadable(this.edits());
    if (toCorrect) {
      this.submitError.set('One of the details needs a correction first.');
      this.goTo(toCorrect);
      return;
    }
    if (this.askName()) {
      this.submitError.set('Choose whether to show your name first.');
      this.focus('show-name-yes');
      return;
    }
    this.submitting.set(true);
    try {
      if (!(await this.save())) {
        this.submitError.set('Your changes are not saved yet, so the entry was not sent. Try again in a moment.');
        return;
      }
      const copy = this.copy();
      if (!copy) return;
      const author = copy.duplicates.length > 0 && this.isAuthor();
      const next = await firstValueFrom(this.api.submit(copy.id, copy.rev, this.changeNote().trim(), author));
      this.copy.set({ ...copy, ...next });
      this.sent.set(true);
      this.announcer.say('Sent for review');
      this.document.defaultView?.scrollTo({ top: 0 });
    } catch (error) {
      const problems = errorBody<{ problems: Problem[] }>(error).problems;
      if (errorStatus(error) === 422 && problems?.length) {
        this.submitProblems.set(problems);
        setTimeout(() => this.focus('problems'));
      } else if (errorStatus(error) === 409) {
        const copy = this.copy();
        if (copy) await this.stale(copy, error);
      } else {
        this.submitError.set(errorMessage(error));
      }
    } finally {
      this.submitting.set(false);
    }
  }

  protected takeBack(): void {
    this.dialog().ask({
      heading: 'Take back from review',
      explain: 'The entry becomes a draft again and leaves the review queue. You can send it again later.',
      confirm: 'Take back',
      run: async () => {
        const copy = this.copy();
        if (!copy) return;
        await firstValueFrom(this.api.unsubmit(copy.id, copy.rev));
        this.sent.set(false);
        await this.load();
      },
    });
  }

  protected discard(): void {
    const published = this.needsNote();
    this.dialog().ask({
      heading: 'Discard this draft',
      explain: published
        ? 'Your unpublished changes are removed. The published version stays online.'
        : 'The draft is removed from your entries. It was never published.',
      confirm: 'Discard draft',
      danger: true,
      run: async () => {
        const copy = this.copy();
        if (!copy) return;
        await firstValueFrom(this.api.discard(copy.id, copy.rev));
        this.edits.set(new Map());
        this.changeNote.set(copy.changeNote);
        this.saveState.set('saved');
        await this.router.navigateByUrl('/my-entries');
      },
    });
  }

  protected goTo(path: string): void {
    const clean = normalisePath(path);
    // Two rules are about the whole entry and have no field of their own.
    const id =
      clean === 'changeNote' ? 'note' : clean === 'content' ? `field-${DOME_FIELDS[0].path}` : `field-${clean}`;
    const target = this.document.getElementById(id) ?? this.document.getElementById('publication');
    const closed = target?.closest('details');
    if (closed) closed.open = true;
    target?.scrollIntoView({ block: 'center' });
    target?.focus({ preventScroll: true });
  }

  private focus(id: string): void {
    const element = this.document.getElementById(id);
    element?.scrollIntoView({ block: 'center' });
    element?.focus({ preventScroll: true });
  }

  private hasUnsaved(): boolean {
    const copy = this.copy();
    return (
      !!copy &&
      (yearIncomplete(this.edits()) || this.heldBack() || buildPatch(copy, this.edits(), this.changeNote()) !== null)
    );
  }

  async canLeave(): Promise<boolean> {
    if (!this.hasUnsaved()) return true;
    if (this.saveState() !== 'conflict' && (await this.save()) && !this.hasUnsaved()) return true;
    return window.confirm('Some changes are not saved. If you leave this page they are lost.');
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsaved()) event.preventDefault();
  }
}
