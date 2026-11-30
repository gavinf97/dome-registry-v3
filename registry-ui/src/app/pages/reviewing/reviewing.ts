import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { errorMessage } from '../../core/api/api-error';
import { ReviewApi } from '../../core/api/review.api';
import { Answer, Journal, VersionSummary } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { DetailsLoader, LineProblem, isDetail, slotsOf, splitId, withDetailsInPlace } from '../../core/dome/details';
import { DOME_SECTIONS, pathCode, pathLabel } from '../../core/dome/fields';
import { plural } from '../../core/dome/labels';
import { plainLine } from '../../core/dome/markdown';
import { checked, val } from '../../core/dom';
import { readDetail, savedValue } from '../../core/editor/editor-state';
import { RegistryTitle } from '../../core/title.strategy';
import { AnswerText } from '../../shared/answer-text';
import { Dialog } from '../../shared/dialog';
import { DiffText } from '../../shared/diff-text';
import { Evidence } from '../../shared/evidence';
import { JournalPicker } from '../../shared/journal-picker';
import { SourceLine } from '../../shared/source-line';
import { DetailList } from '../../shared/detail-list';
import { DetailFields } from '../../shared/detail-fields';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { ReasonDialog, ReasonRequest } from '../../shared/reason-dialog';
import { RunNotes } from '../../shared/run-notes';
import { ScoreBar } from '../../shared/score-bar';
import { StateTag } from '../../shared/state-tag';
import { Tab, Tabs } from '../../shared/tabs';
import { TrailList } from '../../shared/trail-list';
import { AccountPicker } from '../admin/account-picker';

/** One entry as a reviewer sees it. Every control follows a `can` flag from the server. */
@Component({
  selector: 'app-reviewing',
  imports: [
    AccountPicker,
    AnswerText,
    DatePipe,
    DetailFields,
    DetailList,
    Dialog,
    DiffText,
    Evidence,
    JournalPicker,
    LoadError,
    Loading,
    NgTemplateOutlet,
    ReasonDialog,
    RouterLink,
    RunNotes,
    ScoreBar,
    SourceLine,
    StateTag,
    Tabs,
    TrailList,
  ],
  templateUrl: './reviewing.html',
  styleUrl: './reviewing.scss',
})
export class ReviewingPage {
  private readonly api = inject(ReviewApi);
  private readonly admin = inject(AdminApi);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly title = inject(RegistryTitle);
  private readonly ask = viewChild.required(ReasonDialog);
  private readonly person = viewChild.required<Dialog>('personDialog');
  private readonly journalDialog = viewChild.required<Dialog>('journalDialog');

  private readonly details = inject(DetailsLoader).load();

  readonly id = input.required<string>();
  protected readonly sections = DOME_SECTIONS;
  protected readonly plain = plainLine;
  protected readonly val = val;
  protected readonly checked = checked;
  protected readonly label = pathLabel;
  protected readonly code = pathCode;
  protected readonly plural = plural;

  protected readonly tab = signal('changes');
  protected readonly message = signal('');
  protected readonly noteText = signal('');
  protected readonly messageText = signal('');
  protected readonly noteProblem = signal('');
  protected readonly messageProblem = signal('');
  /** Corrections typed but not saved, by path. */
  protected readonly corrections = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly personTask = signal<'assign' | 'transfer'>('assign');
  protected readonly chosenPerson = signal<{ id: string; name: string } | null>(null);
  protected readonly chosenJournal = signal<Journal | null>(null);
  protected readonly dialogReason = signal('');
  protected readonly dialogProblem = signal('');

  protected readonly review = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.get(params),
  });
  protected readonly working = computed(() => (this.review.hasValue() ? this.review.value().working : null));
  protected readonly changes = computed(() =>
    this.review.hasValue() ? withDetailsInPlace(this.review.value().diff).filter((d) => d.changed) : [],
  );
  protected readonly isNew = computed(() => this.review.hasValue() && !this.review.value().published);
  protected readonly toReviewers = computed(() =>
    this.review.hasValue() ? this.review.value().notes.filter((m) => m.audience === 'reviewers') : [],
  );
  protected readonly toOwner = computed(() =>
    this.review.hasValue() ? this.review.value().notes.filter((m) => m.audience === 'owner') : [],
  );
  protected readonly versions = computed(() =>
    this.review.hasValue()
      ? [...(this.review.value().published?.versions ?? [])].sort((a, b) => b.version - a.version)
      : [],
  );
  protected readonly unchecked = computed(() => {
    const w = this.working();
    // `accepted` is true for anything a person wrote, so this counts drafted answers only.
    return w ? Object.values(w.provenance).filter((a) => !a.accepted).length : 0;
  });
  /** Only a submitted copy can be approved, sent back or declined. */
  protected readonly decidable = computed(() => this.working()?.state === 'submitted');
  protected readonly hasControls = computed(() =>
    ['entry.lock', 'entry.transfer', 'entry.setJournal', 'entry.assign', 'entry.purge'].some((a) => this.can(a)),
  );

  protected readonly tabs = computed<Tab[]>(() => [
    { id: 'changes', label: this.isNew() ? 'Answers with evidence' : 'Changes', count: this.isNew() ? undefined : this.changes().length },
    ...(this.isNew() ? [] : [{ id: 'all', label: 'All answers' }]),
    { id: 'notes', label: 'Notes and messages', count: this.toReviewers().length + this.toOwner().length },
    ...(this.versions().length ? [{ id: 'versions', label: 'Versions', count: this.versions().length }] : []),
    { id: 'trail', label: 'History' },
    ...(this.hasControls() ? [{ id: 'controls', label: 'Entry controls' }] : []),
  ]);

  constructor() {
    effect(() => {
      const title = this.working()?.publication.title;
      if (title) this.title.set(`Review: ${title}`);
    });
  }

  protected can(action: string): boolean {
    return this.review.hasValue() && !!this.review.value().can[action];
  }

  protected value(path: string): string {
    const w = this.working();
    return w ? savedValue(w, path) : '';
  }

  protected answer(path: string): Answer | undefined {
    return this.working()?.provenance[path];
  }

  private request(request: Omit<ReasonRequest, 'run'>, run: (reason: string) => Promise<unknown>, done: string, leave = false): void {
    this.ask().ask({
      ...request,
      run: async (reason) => {
        await run(reason);
        this.message.set(done);
        this.announcer.say(done);
        if (leave) await this.router.navigateByUrl('/queue');
        else this.review.reload();
      },
    });
  }

  // Decisions

  protected approve(): void {
    const w = this.working();
    if (!w) return;
    const next = (w.publishedVersion ?? 0) + 1;
    this.request(
      {
        heading: `Publish version ${next}`,
        explain: `The entry becomes public as version ${next}. The author is told. A published version cannot be changed, but a newer one can replace it.`,
        reasonLabel: 'Message to the author',
        reasonHelp: 'The author sees this.',
        reasonOptional: true,
        confirm: 'Approve and publish',
        tick: 'I have read the answers and compared the drafted ones with their evidence',
      },
      (note) => firstValueFrom(this.api.approve(w.id, w.rev, note || undefined)),
      `Version ${next} is published.`,
    );
  }

  protected requestChanges(): void {
    const w = this.working();
    if (!w) return;
    this.request(
      {
        heading: 'Request changes',
        explain: 'The entry goes back to the author with your message. It leaves the queue until they send it again.',
        reasonLabel: 'Message to the author',
        reasonHelp: 'Say which answers need work and why. The author sees this.',
        confirm: 'Send to the author',
      },
      (text) => firstValueFrom(this.api.requestChanges(w.id, w.rev, text)),
      'The author was asked for changes.',
    );
  }

  protected reject(): void {
    const w = this.working();
    if (!w) return;
    this.request(
      {
        heading: 'Decline this submission',
        explain: 'The submission is declined. The author can revise it and send it again. A version that is already published stays online.',
        reasonLabel: 'Message to the author',
        reasonHelp: 'Give the reason. The author sees this.',
        confirm: 'Decline',
        danger: true,
      },
      (text) => firstValueFrom(this.api.reject(w.id, w.rev, text)),
      'The submission was declined.',
    );
  }

  protected withdraw(): void {
    this.request(
      {
        heading: 'Withdraw this entry',
        explain: 'The public page shows that the entry was withdrawn, with your reason. Its address keeps working. The author is told.',
        reasonLabel: 'Reason, shown to the public',
        confirm: 'Withdraw entry',
        danger: true,
      },
      (reason) => firstValueFrom(this.api.withdraw(this.id(), reason)),
      'The entry is withdrawn.',
    );
  }

  protected reinstate(): void {
    this.request(
      {
        heading: 'Reinstate this entry',
        explain: 'The entry returns to the public lists.',
        reasonLabel: 'Reason',
        confirm: 'Reinstate entry',
      },
      (reason) => firstValueFrom(this.api.reinstate(this.id(), reason)),
      'The entry is public again.',
    );
  }

  // Corrections

  protected startCorrection(path: string): void {
    this.corrections.set(new Map(this.corrections()).set(path, this.value(path)));
  }

  protected setCorrection(path: string, value: string): void {
    this.corrections.set(new Map(this.corrections()).set(path, value));
  }

  // Details are corrected together, under their answer.

  protected readonly correctingDetails = signal<ReadonlySet<string>>(new Set());
  protected readonly detailValue = (id: string): string => this.corrections().get(id) ?? this.value(id);
  protected readonly detailProblems = (id: string): LineProblem[] => {
    const typed = this.corrections().get(id);
    return typed === undefined ? [] : (readDetail(id, typed)?.problems ?? []);
  };

  protected hasDetails(path: string): boolean {
    return slotsOf(path).length > 0;
  }

  protected correctDetails(path: string): void {
    this.correctingDetails.set(new Set(this.correctingDetails()).add(path));
  }

  protected keepDetails(path: string): void {
    this.correctingDetails.set(new Set([...this.correctingDetails()].filter((p) => p !== path)));
    this.corrections.set(new Map([...this.corrections()].filter(([id]) => !isDetail(id) || splitId(id).path !== path)));
  }

  protected dropCorrection(path: string): void {
    const next = new Map(this.corrections());
    next.delete(path);
    this.corrections.set(next);
  }

  protected saveCorrections(): void {
    const w = this.working();
    if (!w) return;
    this.correctionProblem.set('');
    const changed = [...this.corrections()].filter(([path, value]) => value !== this.value(path));
    const answers = changed.filter(([path]) => !isDetail(path)).map(([path, value]) => ({ path, value }));
    const details = changed
      .filter(([id]) => isDetail(id))
      .map(([id, typed]) => ({ id, read: readDetail(id, typed) }));
    if (details.some(({ read }) => !read || read.problems.length)) {
      this.correctionProblem.set('One of the details cannot be read yet. Look for the note under it.');
      return;
    }
    if (!changed.length) {
      this.endCorrections();
      return;
    }
    this.request(
      {
        heading: `Correct ${plural(changed.length, details.length ? 'field' : 'answer')}`,
        explain: 'Your change is recorded under your name as a curator edit. The author is told, with your reason.',
        reasonLabel: 'Reason',
        confirm: 'Save corrections',
      },
      async (reason) => {
        await firstValueFrom(
          this.api.correct(w.id, {
            rev: w.rev,
            ...(answers.length ? { answers } : {}),
            ...(details.length
              ? { details: details.map(({ id, read }) => ({ ...splitId(id), value: read?.value ?? null })) }
              : {}),
            reason,
          }),
        );
        this.endCorrections();
      },
      'The corrections are saved.',
    );
  }

  protected readonly correctionProblem = signal('');

  private endCorrections(): void {
    this.corrections.set(new Map());
    this.correctingDetails.set(new Set());
  }

  // Versions

  protected version(v: VersionSummary, action: 'hide' | 'unhide' | 'restore'): void {
    const texts = {
      hide: {
        heading: `Hide version ${v.version}`,
        explain: 'Readers see that this version existed and your reason. They cannot open it.',
        confirm: 'Hide version',
        done: `Version ${v.version} is hidden.`,
      },
      unhide: {
        heading: `Show version ${v.version} again`,
        explain: 'Readers can open this version again.',
        confirm: 'Show version',
        done: `Version ${v.version} is visible again.`,
      },
      restore: {
        heading: `Start again from version ${v.version}`,
        explain: `A new working copy is made from version ${v.version}. It needs review before it is published as a new version.`,
        confirm: 'Make working copy',
        done: `A working copy was made from version ${v.version}.`,
      },
    }[action];
    this.request(
      {
        heading: texts.heading,
        explain: texts.explain,
        reasonLabel: action === 'hide' ? 'Reason, shown to the public' : 'Reason',
        confirm: texts.confirm,
        danger: action === 'hide',
      },
      (reason) => firstValueFrom(this.api.version(this.id(), v.version, action, reason)),
      texts.done,
    );
  }

  // Notes

  protected async sendNote(event: Event, audience: 'reviewers' | 'owner'): Promise<void> {
    event.preventDefault();
    const text = audience === 'reviewers' ? this.noteText : this.messageText;
    const problem = audience === 'reviewers' ? this.noteProblem : this.messageProblem;
    problem.set('');
    if (!text().trim()) {
      problem.set('Write something first.');
      return;
    }
    try {
      await firstValueFrom(this.api.note(this.id(), audience, text().trim()));
      text.set('');
      this.review.reload();
      this.announcer.say(audience === 'owner' ? 'Message sent to the author' : 'Note saved');
    } catch (error) {
      problem.set(errorMessage(error));
    }
  }

  // Entry controls

  protected lock(locked: boolean): void {
    this.request(
      {
        heading: locked ? 'Lock this entry' : 'Unlock this entry',
        explain: locked
          ? 'Nobody can edit, send or approve this entry until it is unlocked.'
          : 'The author can edit the entry again.',
        reasonLabel: 'Reason',
        confirm: locked ? 'Lock entry' : 'Unlock entry',
      },
      (reason) => firstValueFrom(this.admin.lock(this.id(), locked, reason)),
      locked ? 'The entry is locked.' : 'The entry is unlocked.',
    );
  }

  protected openPerson(task: 'assign' | 'transfer'): void {
    this.personTask.set(task);
    this.chosenPerson.set(null);
    this.dialogReason.set('');
    this.dialogProblem.set('');
    this.person().open();
  }

  protected openJournal(): void {
    this.chosenJournal.set(null);
    this.dialogReason.set('');
    this.dialogProblem.set('');
    this.journalDialog().open();
  }

  protected async savePerson(event: Event): Promise<void> {
    event.preventDefault();
    const person = this.chosenPerson();
    const transfer = this.personTask() === 'transfer';
    if (!person) {
      this.dialogProblem.set('Choose a person from the list.');
      return;
    }
    if (transfer && !this.dialogReason().trim()) {
      this.dialogProblem.set('Give a reason. It goes into the history.');
      return;
    }
    await this.fromDialog(
      () =>
        transfer
          ? firstValueFrom(this.admin.transfer(this.id(), person.id, this.dialogReason().trim()))
          : firstValueFrom(this.admin.assign(this.id(), person.id)),
      transfer ? `${person.name} now owns this entry.` : `${person.name} is now the reviewer.`,
      this.person(),
    );
  }

  protected async unassign(): Promise<void> {
    await this.fromDialog(
      () => firstValueFrom(this.admin.assign(this.id(), null)),
      'The entry has no reviewer now.',
      this.person(),
    );
  }

  protected async saveJournal(event: Event, none = false): Promise<void> {
    event.preventDefault();
    if (!none && !this.chosenJournal()) {
      this.dialogProblem.set('Choose a journal from the list.');
      return;
    }
    if (!this.dialogReason().trim()) {
      this.dialogProblem.set('Give a reason. It goes into the history.');
      return;
    }
    await this.fromDialog(
      () =>
        firstValueFrom(
          this.admin.setJournal(this.id(), none ? null : this.chosenJournal()!.id, this.dialogReason().trim()),
        ),
      none ? 'The entry has no journal now.' : `The journal is now ${this.chosenJournal()!.name}.`,
      this.journalDialog(),
    );
  }

  private async fromDialog(run: () => Promise<unknown>, done: string, dialog: Dialog): Promise<void> {
    this.dialogProblem.set('');
    try {
      await run();
      dialog.close();
      this.message.set(done);
      this.announcer.say(done);
      this.review.reload();
    } catch (error) {
      this.dialogProblem.set(errorMessage(error));
    }
  }

  protected purge(): void {
    this.request(
      {
        heading: 'Remove this entry for good',
        explain:
          'Every version, draft and note is deleted. A page at the same address says that the entry was removed. Use this for legal requests only. It cannot be undone.',
        reasonLabel: 'Reason, shown to the public',
        confirm: 'Remove for good',
        danger: true,
        typed: this.id(),
      },
      (reason) => firstValueFrom(this.admin.purge(this.id(), this.id(), reason)),
      'The entry was removed.',
      true,
    );
  }
}
