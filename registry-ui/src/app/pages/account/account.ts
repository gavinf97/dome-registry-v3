import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AccountApi, AccountPatch } from '../../core/api/account.api';
import { errorMessage } from '../../core/api/api-error';
import { AlertChoice } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { AuthStore } from '../../core/auth/auth.store';
import { checked, val } from '../../core/dom';
import { plural } from '../../core/dome/labels';
import { CopyButton } from '../../shared/copy-button';
import { InfoTip } from '../../shared/info-tip';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { NameAsked } from '../../core/auth/name-asked';
import { NameChoice } from '../../shared/name-choice';
import { PageBand } from '../../shared/page-band';
import { ReasonDialog } from '../../shared/reason-dialog';
import { RoleMarks } from '../admin/role-marks';
import { SignInIds } from './sign-in-ids';

const ALERTS: { id: AlertChoice; label: string }[] = [
  { id: 'immediate', label: 'At once' },
  { id: 'daily', label: 'Once a day' },
  { id: 'off', label: 'Off' },
];

@Component({
  selector: 'app-account',
  imports: [InfoTip, CopyButton, DatePipe, LoadError, Loading, NameChoice, PageBand, ReasonDialog, RoleMarks, RouterLink, SignInIds],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class AccountPage {
  private readonly api = inject(AccountApi);
  private readonly announcer = inject(Announcer);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthStore);
  private readonly nameAsked = inject(NameAsked);
  protected readonly askName = this.nameAsked.pending;
  private readonly dialog = viewChild.required(ReasonDialog);

  protected readonly val = val;
  protected readonly checked = checked;
  protected readonly alertChoices = ALERTS;
  protected readonly account = computed(() => this.auth.account());

  protected readonly name = linkedSignal(() => this.account()?.name ?? '');
  protected readonly showName = linkedSignal(() => this.account()?.showName ?? false);
  protected readonly email = linkedSignal(() => this.account()?.email ?? '');
  protected readonly alerts = linkedSignal<AlertChoice>(() => this.account()?.alerts ?? 'immediate');
  protected readonly profileMessage = signal<{ text: string; bad: boolean } | null>(null);
  protected readonly alertMessage = signal<{ text: string; bad: boolean } | null>(null);

  protected readonly providers = rxResource({ stream: () => this.api.providers() });
  protected readonly tokens = rxResource({ stream: () => this.api.tokens() });
  protected readonly claims = rxResource({ stream: () => this.api.claims() });
  protected readonly claimRequests = rxResource({ stream: () => this.api.claimRequests() });

  protected readonly tokenName = signal('');
  protected readonly tokenDays = signal(30);
  /** Shown once, and gone when the page closes. */
  protected readonly newToken = signal('');
  protected readonly tokenProblem = signal('');
  protected readonly chosenClaims = signal<ReadonlySet<string>>(new Set());
  protected readonly claimMessage = signal('');

  protected readonly canLinkOrcid = computed(() => this.unlinked().some((p) => p.id === 'orcid'));
  protected readonly unlinked = computed(() => {
    if (!this.providers.hasValue()) return [];
    const linked = new Set(this.account()?.identities.map((i) => i.provider));
    return this.providers.value().filter((p) => !linked.has(p.id));
  });

  protected providerLabel(id: string): string {
    return (this.providers.hasValue() && this.providers.value().find((p) => p.id === id)?.label) || id;
  }

  protected async saveProfile(event: Event): Promise<void> {
    event.preventDefault();
    this.nameAsked.done();
    await this.save({ name: this.name().trim(), showName: this.showName() }, this.profileMessage, 'Profile saved.');
  }

  protected async saveAlerts(event: Event): Promise<void> {
    event.preventDefault();
    const patch: AccountPatch = { alerts: this.alerts() };
    const email = this.email().trim();
    const changed = email !== (this.account()?.email ?? '');
    if (changed) patch.email = email;
    await this.save(
      patch,
      this.alertMessage,
      changed && email
        ? `Saved - open the link we sent to ${email} to confirm the address.`
        : 'Alerts saved.',
    );
  }

  private async save(
    patch: AccountPatch,
    message: ReturnType<typeof signal<{ text: string; bad: boolean } | null>>,
    done: string,
  ): Promise<void> {
    message.set(null);
    try {
      await firstValueFrom(this.api.update(patch));
      await this.auth.refresh();
      message.set({ text: done, bad: false });
    } catch (error) {
      message.set({ text: errorMessage(error), bad: true });
    }
  }

  protected async createToken(event: Event): Promise<void> {
    event.preventDefault();
    this.tokenProblem.set('');
    if (!this.tokenName().trim()) {
      this.tokenProblem.set('Give the token a name.');
      return;
    }
    try {
      const { token } = await firstValueFrom(
        this.api.createToken(this.tokenName().trim(), this.tokenDays()),
      );
      this.newToken.set(token);
      this.tokenName.set('');
      this.tokens.reload();
      this.announcer.say('Token created, copy it now.');
    } catch (error) {
      this.tokenProblem.set(errorMessage(error));
    }
  }

  protected revoke(id: string, name: string): void {
    this.dialog().ask({
      heading: 'Remove this token',
      explain: `Anything that uses "${name}" stops working at once.`,
      confirm: 'Remove token',
      danger: true,
      run: async () => {
        await firstValueFrom(this.api.revokeToken(id));
        this.tokens.reload();
        this.announcer.say('Token removed');
      },
    });
  }

  protected toggleClaim(id: string, on: boolean): void {
    const next = new Set(this.chosenClaims());
    if (on) next.add(id);
    else next.delete(id);
    this.chosenClaims.set(next);
  }

  protected async claim(): Promise<void> {
    this.claimMessage.set('');
    try {
      const { claimed, refused } = await firstValueFrom(this.api.claim([...this.chosenClaims()]));
      this.chosenClaims.set(new Set());
      this.claims.reload();
      const done = claimed.length ? `${plural(claimed.length, 'entry is', 'entries are')} now in My entries.` : '';
      const not = refused.length ? `These could not be claimed: ${refused.join(', ')}.` : '';
      this.claimMessage.set([done, not].filter(Boolean).join(' '));
    } catch (error) {
      this.claimMessage.set(errorMessage(error));
    }
  }

  protected remove(): void {
    this.dialog().ask({
      heading: 'Delete your account',
      explain:
        'This permanently removes your name, email, logins and unpublished drafts, and keeps published entries without your name.',
      confirm: 'Delete my account',
      danger: true,
      typed: 'delete',
      run: async () => {
        await firstValueFrom(this.api.remove());
        this.auth.forget();
        await this.router.navigateByUrl('/');
        this.announcer.say('Your account is deleted');
      },
    });
  }
}
