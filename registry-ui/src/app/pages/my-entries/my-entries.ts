import { DatePipe } from '@angular/common';
import { Component, inject, input, numberAttribute, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { EntriesApi } from '../../core/api/entries.api';
import { MyEntry, PublicStatus } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { val } from '../../core/dom';
import { stateLabel } from '../../core/dome/labels';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { Pager } from '../../shared/pager';
import { ReasonDialog } from '../../shared/reason-dialog';
import { ScoreBar } from '../../shared/score-bar';
import { StateTag } from '../../shared/state-tag';

const STATES: PublicStatus[] = ['draft', 'changes_requested', 'submitted', 'published', 'rejected', 'withdrawn'];

@Component({
  selector: 'app-my-entries',
  imports: [DatePipe, LoadError, Loading, Pager, ReasonDialog, RouterLink, ScoreBar, StateTag],
  templateUrl: './my-entries.html',
  styleUrl: './my-entries.scss',
})
export class MyEntries {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly dialog = viewChild.required(ReasonDialog);

  readonly state = input('');
  readonly skip = input(0, { transform: (v: unknown) => numberAttribute(v, 0) });
  protected readonly limit = 20;
  protected readonly states = STATES.map((id) => ({ id, label: stateLabel(id).text }));
  protected readonly message = signal('');
  protected readonly val = val;

  protected readonly entries = rxResource({
    params: () => ({ state: (this.state() ?? '') as PublicStatus | '', skip: this.skip(), limit: this.limit }),
    stream: ({ params }) => this.api.mine(params),
  });

  protected set(changes: Record<string, string | number | null>): void {
    void this.router.navigate([], { queryParams: changes, queryParamsHandling: 'merge' });
  }

  /** The words on the button say what opening the entry means in its state. */
  protected openLabel(entry: MyEntry): string {
    switch (entry.status) {
      case 'draft':
        return 'Continue';
      case 'changes_requested':
        return 'See the request';
      case 'submitted':
      case 'withdrawn':
        return 'View';
      case 'rejected':
        return 'Revise';
      default:
        return 'Edit';
    }
  }

  protected publicNote(entry: MyEntry): string {
    if (!entry.version) return 'Not published yet';
    return entry.status === 'withdrawn'
      ? 'No longer in the public lists'
      : `Version ${entry.version} is published`;
  }

  protected discard(entry: MyEntry): void {
    this.dialog().ask({
      heading: 'Discard this draft',
      explain: entry.version
        ? 'Your unpublished changes are removed. The published version stays online.'
        : 'The draft is removed from your entries. It was never published.',
      confirm: 'Discard draft',
      danger: true,
      run: async () => {
        await firstValueFrom(this.api.discard(entry.id, entry.rev));
        this.entries.reload();
        this.announcer.say('Draft discarded');
      },
    });
  }

  protected takeBack(entry: MyEntry): void {
    this.dialog().ask({
      heading: 'Take back from review',
      explain: 'The entry becomes a draft again and leaves the review queue. You can send it again later.',
      confirm: 'Take back',
      run: async () => {
        await firstValueFrom(this.api.unsubmit(entry.id, entry.rev));
        this.entries.reload();
        this.announcer.say('The entry is a draft again');
      },
    });
  }

  protected withdraw(entry: MyEntry): void {
    this.dialog().ask({
      heading: 'Ask for withdrawal',
      explain: 'A curator decides. A withdrawn entry keeps its address and shows your reason.',
      reasonLabel: 'Reason',
      confirm: 'Send request',
      run: async (reason) => {
        await firstValueFrom(this.api.requestWithdrawal(entry.id, reason));
        this.message.set('Your request was sent to the curators.');
      },
    });
  }
}
