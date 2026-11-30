import { DatePipe } from '@angular/common';
import { Component, DestroyRef, DOCUMENT, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorBody, errorMessage, errorStatus, StaleInfo } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { Answer, Problem, WorkingCopy } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { HasUnsavedWork } from '../../core/auth/guards';
import { NameAsked } from '../../core/auth/name-asked';
import { DOME_FIELDS, DOME_SECTIONS, DomeField, normalisePath, pathLabel } from '../../core/dome/fields';
import { plural, sourceLabel } from '../../core/dome/labels';
import { val } from '../../core/dom';
import {
  Conflict,
  LocalEdit,
  PublicationKey,
  buildPatch,
  fieldStatus,
  findConflicts,
  savedValue,
  settle,
  unaccepted,
  yearIncomplete,
} from '../../core/editor/editor-state';
import { RegistryTitle } from '../../core/title.strategy';
import { DiffText } from '../../shared/diff-text';
import { Evidence } from '../../shared/evidence';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { NameChoice } from '../../shared/name-choice';
import { ReasonDialog } from '../../shared/reason-dialog';
import { ScoreBar } from '../../shared/score-bar';
import { StateTag } from '../../shared/state-tag';
import { JournalRequestForm } from './journal-request';
import { Steps } from './steps';

type SaveState = 'saved' | 'waiting' | 'saving' | 'failed' | 'conflict';

const SAVE_AFTER_MS = 1500;
const PUBLICATION_ROWS: { key: PublicationKey; label: string; help: string; wide: boolean }[] = [
  { key: 'title', label: 'Title', help: '', wide: true },
  { key: 'authors', label: 'Authors', help: 'In the order of the paper, for example "Rossi M, Lind K".', wide: true },
  { key: 'year', label: 'Year', help: '', wide: false },
  { key: 'doi', label: 'DOI', help: 'Without https://doi.org/', wide: false },
  { key: 'pmid', label: 'PubMed ID (optional)', help: '', wide: false },
  { key: 'pmcid', label: 'PubMed Central ID (optional)', help: '', wide: false },
];

/** Steps 4 and 5, and every later edit. One form for drafted and hand-written answers. */
@Component({
  selector: 'app-editor',
  imports: [
    DatePipe,
    DiffText,
    Evidence,
    JournalRequestForm,
    LoadError,
    Loading,
    NameChoice,
    ReasonDialog,
    RouterLink,
    ScoreBar,
    StateTag,
    Steps,
  ],
  templateUrl: './editor.html',
  styleUrl: './editor.scss',
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class Editor implements HasUnsavedWork {
  private readonly api = inject(EntriesApi);
  private readonly nameAsked = inject(NameAsked);
  private readonly announcer = inject(Announcer);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly title = inject(RegistryTitle);
  private readonly dialog = viewChild.required(ReasonDialog);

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
  protected readonly answered = computed(() => {
    const copy = this.copy();
    if (!copy) return 0;
    return DOME_FIELDS.filter((f) => this.value(f.path).trim()).length;
  });
  protected readonly ownerMessages = computed(() =>
    (this.copy()?.messages ?? []).filter((m) => m.audience === 'owner'),
  );
  protected readonly saveText = computed(() => {
    switch (this.saveState()) {
      case 'waiting':
        return 'Changes not saved yet';
      case 'saving':
        return 'Saving';
      case 'failed':
        return 'Not saved';
      case 'conflict':
        return 'Not saved. Compare the two versions';
      default:
        return this.savedAt() ? 'Saved' : 'All changes saved';
    }
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.load(id));
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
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
    const previous = this.edits().get(path);
    this.setEdit(path, { ...previous, value });
  }

  /** "Accept" says the person has checked the answer, with or without changing it. */
  protected accept(field: DomeField): void {
    this.setEdit(field.path, { value: this.value(field.path), accepted: true });
    this.announcer.say(`${field.label} accepted. ${plural(this.waiting().length, 'answer')} left to check.`);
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

  private setEdit(path: string, edit: LocalEdit): void {
    this.edits.set(new Map(this.edits()).set(path, edit));
    this.schedule();
  }

  private schedule(): void {
    if (this.saveState() !== 'conflict') this.saveState.set('waiting');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), SAVE_AFTER_MS);
  }

  /** Returns true when the server holds everything on the page. */
  protected async save(): Promise<boolean> {
    clearTimeout(this.timer);
    const copy = this.copy();
    if (!copy || this.saveState() === 'conflict') return false;
    if (this.saveState() === 'saving') {
      this.schedule();
      return false;
    }
    const patch = buildPatch(copy, this.edits(), this.changeNote());
    if (!patch) {
      this.saveState.set('saved');
      return true;
    }
    this.saveState.set('saving');
    this.saveProblem.set('');
    try {
      const next = await firstValueFrom(this.api.save(copy.id, patch));
      this.copy.set(next);
      this.edits.set(settle(patch, next, this.edits()));
      this.submitProblems.set([]);
      this.savedAt.set(new Date());
      if (buildPatch(next, this.edits(), this.changeNote())) {
        this.schedule();
        return false;
      }
      this.saveState.set('saved');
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
      const next = await firstValueFrom(this.api.submit(copy.id, copy.rev, this.changeNote().trim()));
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
      (yearIncomplete(this.edits()) || buildPatch(copy, this.edits(), this.changeNote()) !== null)
    );
  }

  async canLeave(): Promise<boolean> {
    if (!this.hasUnsaved()) return true;
    if (this.saveState() !== 'conflict' && (await this.save())) return true;
    return window.confirm('Some changes are not saved. If you leave this page they are lost.');
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsaved()) event.preventDefault();
  }
}
