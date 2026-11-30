import { Component, computed, inject, input, linkedSignal, numberAttribute, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApi } from '../../core/api/admin.api';
import { ReviewApi } from '../../core/api/review.api';
import { AssignResult, QueuePage } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { AuthStore } from '../../core/auth/auth.store';
import { val } from '../../core/dom';
import { plural } from '../../core/dome/labels';
import { Dialog } from '../../shared/dialog';
import { errorMessage } from '../../core/api/api-error';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Pager } from '../../shared/pager';
import { AccountPicker } from '../admin/account-picker';
import { QueueList } from './queue-list';

const LIMIT = 20;

@Component({
  selector: 'app-queue',
  imports: [AccountPicker, Dialog, LoadError, Loading, Pager, QueueList],
  templateUrl: './queue.html',
  styleUrl: './queue.scss',
})
export class Queue {
  private readonly api = inject(ReviewApi);
  private readonly admin = inject(AdminApi);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  protected readonly auth = inject(AuthStore);
  private readonly dialog = viewChild.required(Dialog);

  readonly q = input('');
  readonly journal = input('');
  readonly state = input('');
  readonly ai = input('');
  readonly duplicate = input('');
  readonly assigned = input('');
  readonly sort = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });

  protected readonly limit = LIMIT;
  protected readonly filtersOpen = signal(false);
  protected readonly val = val;
  protected readonly plural = plural;
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly assignee = signal<{ id: string; name: string } | null>(null);
  protected readonly assignProblem = signal('');

  /** The outline gives no `can` for the queue, so this is the one hint taken from the account. */
  protected readonly canAssign = computed(() => !!this.auth.account()?.isAdmin);
  protected readonly assignFailures = signal<AssignResult[]>([]);

  /** A curator with one journal has nothing to choose. An admin can ask for entries with none. */
  protected readonly journalChoices = computed(() => {
    const account = this.auth.account();
    if (!account) return [];
    const choices = [{ id: '', name: account.isAdmin ? 'All journals' : 'All my journals' }, ...account.curatorOf];
    if (account.isAdmin) choices.push({ id: 'none', name: 'No journal' });
    const chosen = this.journal();
    if (chosen && !choices.some((c) => c.id === chosen)) choices.push({ id: chosen, name: chosen });
    return !account.isAdmin && account.curatorOf.length < 2 ? [] : choices;
  });

  /** Each state with the number of entries in it, for the other filters in use. */
  protected readonly states = computed(() => {
    const counts = this.page()?.counts;
    const n = (id: string): string => (counts?.[id] === undefined ? '' : ` (${counts[id]})`);
    return [
      { id: '', label: 'Waiting for a decision' },
      { id: 'submitted', label: `Awaiting review${n('submitted')}` },
      { id: 'withdrawal_requested', label: `Withdrawal requested${n('withdrawal_requested')}` },
      { id: 'changes_requested', label: `Changes requested${n('changes_requested')}` },
      { id: 'draft', label: `Drafts${n('draft')}` },
      { id: 'published', label: `Published${n('published')}` },
      { id: 'rejected', label: `Declined${n('rejected')}` },
      { id: 'withdrawn', label: `Withdrawn${n('withdrawn')}` },
      { id: 'all', label: 'All states' },
    ];
  });

  protected readonly queue = rxResource({
    params: () => ({
      q: this.q(),
      journal: this.journal(),
      state: this.state(),
      ai: this.ai(),
      duplicate: this.duplicate(),
      assigned: this.assigned(),
      sort: this.sort(),
      skip: this.skip(),
      limit: LIMIT,
    }),
    stream: ({ params }) => this.api.queue(params),
  });
  protected readonly page = linkedSignal<QueuePage | undefined, QueuePage | undefined>({
    source: () => (this.queue.hasValue() ? this.queue.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly filtered = computed(
    () => !!(this.q() || this.journal() || this.state() || this.ai() || this.duplicate() || this.assigned()),
  );

  protected set(changes: Record<string, string | number | null>): void {
    const clean = Object.fromEntries(
      Object.entries(changes).map(([key, value]) => [key, value === '' || value === 0 ? null : value]),
    );
    void this.router.navigate([], { queryParams: { skip: null, ...clean }, queryParamsHandling: 'merge' });
  }

  protected search(event: Event, q: string): void {
    event.preventDefault();
    this.set({ q: q.trim() });
  }

  protected clear(): void {
    void this.router.navigate([], { queryParams: {} });
  }

  protected goTo(skip: number): void {
    void this.router.navigate([], { queryParams: { skip: skip || null }, queryParamsHandling: 'merge' });
  }

  protected titleOf(id: string): string {
    return this.page()?.items.find((i) => i.id === id)?.title || id;
  }

  protected openAssign(): void {
    this.assignFailures.set([]);
    this.assignee.set(null);
    this.assignProblem.set('');
    this.dialog().open();
  }

  protected async assign(event: Event): Promise<void> {
    event.preventDefault();
    const person = this.assignee();
    if (!person) {
      this.assignProblem.set('Choose a person from the list.');
      return;
    }
    try {
      const { results } = await firstValueFrom(this.admin.assignMany([...this.chosen()], person.id));
      const failed = results.filter((r) => !r.ok);
      const count = results.length - failed.length;
      this.assignFailures.set(failed);
      this.chosen.set(new Set(failed.map((r) => r.id)));
      this.dialog().close();
      this.queue.reload();
      this.announcer.say(`${plural(count, 'entry', 'entries')} assigned to ${person.name}`);
    } catch (error) {
      this.assignProblem.set(errorMessage(error));
    }
  }
}
