import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AccountRecord, AdminApi } from '../../core/api/admin.api';
import { AdminAccount, Journal } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { AuthStore } from '../../core/auth/auth.store';
import { val } from '../../core/dom';
import { plural } from '../../core/dome/labels';
import { plainLine } from '../../core/dome/markdown';
import { RegistryTitle } from '../../core/title.strategy';
import { JournalPicker } from '../../shared/journal-picker';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { ReasonDialog } from '../../shared/reason-dialog';
import { StateTag } from '../../shared/state-tag';
import { SignInIds } from '../account/sign-in-ids';
import { ActivityList } from './activity-list';
import { RoleMarks } from './role-marks';

type HeldGrant = AccountRecord['grants'][number];

/** One person: who they are, how they sign in, what they may do and what they did. */
@Component({
  selector: 'app-admin-account',
  imports: [ActivityList, DatePipe, JournalPicker, LoadError, Loading, PageBand, ReasonDialog, RoleMarks, RouterLink, SignInIds, StateTag],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class AdminAccountPage {
  private readonly api = inject(AdminApi);
  private readonly announcer = inject(Announcer);
  private readonly auth = inject(AuthStore);
  private readonly title = inject(RegistryTitle);
  private readonly dialog = viewChild.required(ReasonDialog);
  readonly id = input.required<string>();

  protected readonly val = val;
  protected readonly plural = plural;
  protected readonly plain = plainLine;
  protected readonly today = new Date().toISOString().slice(0, 10);

  protected readonly account = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.account(params),
  });
  /** Kept while it loads again, and dropped when another person is opened. */
  protected readonly record = linkedSignal<
    { id: string; value: AccountRecord | undefined },
    AccountRecord | undefined
  >({
    source: () => ({ id: this.id(), value: this.account.hasValue() ? this.account.value() : undefined }),
    computation: ({ id, value }, previous) => value ?? (previous?.source.id === id ? previous.value : undefined),
  });

  protected readonly journal = linkedSignal<string, Journal | null>({ source: this.id, computation: () => null });
  protected readonly endsAt = signal('');
  protected readonly problem = signal('');
  protected readonly message = linkedSignal<string, string>({ source: this.id, computation: () => '' });
  /** A new number makes the form new, with an empty journal. */
  protected readonly form = signal(0);

  protected readonly isSelf = computed(() => this.auth.account()?.id === this.id());

  /** Roles that count now, then the past ones. */
  protected readonly grants = computed(() => {
    const live = (g: HeldGrant) => Number(g.state === 'live');
    return [...(this.record()?.grants ?? [])].sort(
      (a, b) => live(b) - live(a) || b.grantedAt.localeCompare(a.grantedAt),
    );
  });
  /** The API names only journals whose team is started here. */
  private readonly working = computed(() => new Set(this.record()?.account.curatorOf.map((j) => j.id)));

  constructor() {
    effect(() => {
      const name = this.record()?.account.name;
      if (name) this.title.set(name);
    });
  }

  protected works(grant: HeldGrant): boolean {
    return grant.valid && this.working().has(grant.journalId);
  }

  protected give(event: Event, account: AdminAccount): void {
    event.preventDefault();
    const journal = this.journal();
    if (!journal) {
      this.problem.set('Choose a journal from the list.');
      return;
    }
    this.problem.set('');
    // The last day counts in full, so the role ends when that day does.
    const last = this.endsAt() ? new Date(`${this.endsAt()}T23:59:59`) : null;
    const until = last ? ` until ${last.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : '';
    const start = journal.active ? '' : ', once the team of the journal is started';
    this.dialog().ask({
      heading: 'Give a curator role',
      explain: `${account.name} can see and decide on entries of ${journal.name}${until}${start}.`,
      confirm: 'Give the role',
      run: async () => {
        await firstValueFrom(this.api.addGrant(journal.id, account.id, last?.toISOString()));
        this.done(`${account.name} is now a curator of ${journal.name}.`);
        this.journal.set(null);
        this.endsAt.set('');
        this.form.update((n) => n + 1);
      },
    });
  }

  protected end(grant: HeldGrant, account: AdminAccount): void {
    this.dialog().ask({
      heading: 'End this curator role',
      explain: `${account.name} loses access to entries of ${grant.journal.name} at once, and what they did stays in the history.`,
      reasonLabel: 'Reason',
      confirm: 'End the role',
      danger: true,
      run: async (reason) => {
        await firstValueFrom(this.api.removeGrant(grant.id, reason));
        this.done(`The role for ${grant.journal.name} has ended.`);
      },
    });
  }

  protected suspend(account: AdminAccount): void {
    const on = !account.suspended;
    this.dialog().ask({
      heading: on ? `Suspend ${account.name}` : `Restore ${account.name}`,
      explain: on
        ? 'The person is signed out and cannot write or review, and their entries stay.'
        : 'The person can sign in and write again, without any journal access that was removed.',
      reasonLabel: 'Reason',
      confirm: on ? 'Suspend account' : 'Restore account',
      danger: on,
      run: async (reason) => {
        await firstValueFrom(this.api.suspend(account.id, on, reason));
        this.done(on ? 'The account is suspended.' : 'The account is restored.');
      },
    });
  }

  private done(message: string): void {
    this.message.set(message);
    this.announcer.say(message);
    this.account.reload();
  }
}
