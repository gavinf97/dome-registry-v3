import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, numberAttribute, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Observable, firstValueFrom, forkJoin, map, of, switchMap } from 'rxjs';
import { EntriesApi } from '../../core/api/entries.api';
import { MyEntry, PublicStatus } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { flagLabel, stateLabel } from '../../core/dome/labels';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { Pager } from '../../shared/pager';
import { ReasonDialog } from '../../shared/reason-dialog';
import { ScoreBar } from '../../shared/score-bar';
import { StateProgress } from '../../shared/state-progress';
import { StateTab, StateTabs, stateTab } from '../../shared/state-tabs';
import { StateTag } from '../../shared/state-tag';

const STATES: PublicStatus[] = ['draft', 'submitted', 'rejected', 'published', 'removed'];
/** A list up to this long is counted here. The API gives no counts for a longer one. */
const SHORT = 50;

type Counts = Record<PublicStatus | 'all', number>;

@Component({
  selector: 'app-my-entries',
  imports: [DatePipe, LoadError, Loading, PageBand, Pager, ReasonDialog, RouterLink, ScoreBar, StateProgress, StateTabs, StateTag],
  templateUrl: './my-entries.html',
  styleUrl: './my-entries.scss',
})
export class MyEntries {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly dialog = viewChild.required(ReasonDialog);

  readonly state = input('', { transform: (v: string | undefined) => v ?? '' });
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });
  protected readonly limit = 20;
  protected readonly flagLabel = flagLabel;
  protected readonly message = signal('');

  protected readonly entries = rxResource({
    params: () => ({ state: this.state() as PublicStatus | '', skip: this.skip(), limit: this.limit }),
    stream: ({ params }) => this.api.mine(params),
  });

  /** Counted again after each action, and never when only the tab changes. */
  private readonly changes = signal(0);
  protected readonly counts = rxResource({
    params: () => this.changes(),
    stream: () => this.count(),
  });
  protected readonly tabs = computed<StateTab[]>(() => {
    const counts = this.counts.hasValue() ? this.counts.value() : null;
    const failed = !!this.counts.error();
    const of = (id: keyof Counts): number | null | undefined => (failed ? undefined : (counts?.[id] ?? null));
    const removed = !!counts?.removed || this.state() === 'removed';
    return [
      { id: '', label: 'All', icon: 'list', tone: 'is-navy', count: of('all') },
      ...STATES.filter((id) => id !== 'removed' || removed).map((id) => stateTab(id, of(id))),
    ];
  });

  private count(): Observable<Counts> {
    const all = (): Counts => ({ all: 0, draft: 0, submitted: 0, rejected: 0, published: 0, removed: 0 });
    return this.api.mine({ limit: SHORT }).pipe(
      switchMap(({ items, total }) => {
        if (total <= items.length) {
          const counts = { ...all(), all: total };
          for (const item of items) counts[item.status]++;
          return of(counts);
        }
        return forkJoin(STATES.map((state) => this.api.mine({ state, limit: 1 }))).pipe(
          map((pages) => STATES.reduce((counts, state, i) => ({ ...counts, [state]: pages[i].total }), { ...all(), all: total })),
        );
      }),
    );
  }

  private refresh(): void {
    this.entries.reload();
    this.changes.update((n) => n + 1);
  }

  protected tone(entry: MyEntry): string {
    return stateLabel(entry.status).tone;
  }

  /** A draft with nothing reported may never have been started. The next page decides. */
  protected link(entry: MyEntry): string[] {
    const fresh = entry.status === 'draft' && !entry.version && !entry.score.total;
    return fresh ? ['/submit', entry.id, 'copilot'] : ['/submit', entry.id];
  }

  protected set(changes: Record<string, string | number | null>): void {
    void this.router.navigate([], { queryParams: changes, queryParamsHandling: 'merge' });
  }

  /** The words on the button say what opening the entry means in its state. */
  protected openLabel(entry: MyEntry): string {
    switch (entry.status) {
      case 'draft':
        return 'Continue';
      case 'submitted':
      case 'removed':
        return 'View';
      case 'rejected':
        return 'Revise';
      default:
        return 'Edit';
    }
  }

  protected publicNote(entry: MyEntry): string {
    if (!entry.version) return 'Not released yet';
    return entry.status === 'removed'
      ? 'No longer in the public lists'
      : `Version ${entry.version} is released`;
  }

  protected discard(entry: MyEntry): void {
    this.dialog().ask({
      heading: 'Discard this draft',
      explain: entry.version
        ? 'This removes your unpublished changes and keeps the published version online.'
        : 'This removes the unpublished draft from your entries.',
      confirm: 'Discard draft',
      danger: true,
      run: async () => {
        await firstValueFrom(this.api.discard(entry.id, entry.rev));
        this.refresh();
        this.announcer.say('Draft discarded');
      },
    });
  }

  protected takeBack(entry: MyEntry): void {
    this.dialog().ask({
      heading: 'Take back from review',
      explain: 'The entry leaves the review queue and becomes a draft you can send again later.',
      confirm: 'Take back',
      run: async () => {
        await firstValueFrom(this.api.unsubmit(entry.id, entry.rev));
        this.refresh();
        this.announcer.say('The entry is a draft again');
      },
    });
  }

  protected askRemoval(entry: MyEntry): void {
    this.dialog().ask({
      heading: 'Ask for a notice or removal',
      explain: 'A curator or admin decides, and the address of the entry and the details of the paper stay.',
      reasonLabel: 'Reason',
      confirm: 'Send request',
      run: async (reason) => {
        await firstValueFrom(this.api.requestRemoval(entry.id, reason));
        this.message.set('Your request was sent to the curators.');
      },
    });
  }
}
