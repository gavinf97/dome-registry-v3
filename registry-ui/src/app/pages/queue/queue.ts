import { Component, computed, inject, input, linkedSignal, numberAttribute, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, firstValueFrom, of } from 'rxjs';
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
import { PageBand } from '../../shared/page-band';
import { Pager } from '../../shared/pager';
import { StateTab, StateTabs, stateTab } from '../../shared/state-tabs';
import { AccountPicker } from '../admin/account-picker';
import { QueueList } from './queue-list';

const LIMIT = 20;
const PUBLIC = ['draft', 'submitted', 'rejected', 'published', 'removed'];

@Component({
  selector: 'app-queue',
  imports: [AccountPicker, Dialog, LoadError, Loading, PageBand, Pager, QueueList, StateTabs],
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
  readonly state = input('', { transform: (v: string | undefined) => v ?? '' });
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
  protected readonly tabs = computed<StateTab[]>(() => {
    const page = this.page();
    const of = (id: string): number | null => (page ? (page.counts[id] ?? 0) : null);
    return [
      // An entry that waits and has a request is in both counts, so this one comes from its own list.
      { id: '', label: 'To decide', icon: 'bell', tone: 'is-navy', count: this.waiting() },
      stateTab('submitted', of('submitted')),
      { id: 'removal_requested', label: 'Removal requested', icon: 'flag', tone: 'is-danger', count: of('removal_requested') },
      stateTab('draft', of('draft')),
      stateTab('rejected', of('rejected')),
      stateTab('published', of('published')),
      ...(of('removed') || this.state() === 'removed' ? [stateTab('removed', of('removed'))] : []),
      { id: 'all', label: 'All', icon: 'list', tone: 'is-navy', count: page ? PUBLIC.reduce((n, id) => n + (page.counts[id] ?? 0), 0) : null },
    ];
  });

  private readonly filters = computed(() => ({
    q: this.q(),
    journal: this.journal(),
    ai: this.ai(),
    duplicate: this.duplicate(),
    assigned: this.assigned(),
  }));
  protected readonly queue = rxResource({
    params: () => ({ ...this.filters(), state: this.state(), sort: this.sort(), skip: this.skip(), limit: LIMIT }),
    stream: ({ params }) => this.api.queue(params),
  });
  protected readonly page = linkedSignal<QueuePage | undefined, QueuePage | undefined>({
    source: () => (this.queue.hasValue() ? this.queue.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  /** How many entries need a decision, with the other filters in use. Asked for when another tab is open. */
  private readonly toDecide = rxResource({
    params: () => (this.state() ? this.filters() : undefined),
    stream: ({ params }) => this.api.queue({ ...params, state: '', limit: 1 }).pipe(catchError(() => of(null))),
  });
  private readonly waiting = computed<number | null | undefined>(() => {
    if (!this.state()) return this.page()?.total ?? null;
    if (!this.toDecide.hasValue()) return null;
    return this.toDecide.value()?.total;
  });
  protected readonly filtered = computed(
    () => !!(this.q() || this.journal() || this.ai() || this.duplicate() || this.assigned()),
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
    void this.router.navigate([], { queryParams: { state: this.state() || null } });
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
