import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AccountApi } from '../../core/api/account.api';
import { errorMessage } from '../../core/api/api-error';
import { AuthStore } from '../../core/auth/auth.store';

/**
 * Opened from the link in the email, /account/confirm-email#token=... The part after # never goes to
 * a server in an address. It is read once and taken out of the address bar. Confirming asks for a
 * press, so a mail scanner that opens links cannot do it.
 */
@Component({
  selector: 'app-confirm-email',
  imports: [RouterLink],
  template: `
    <div class="page">
      <div class="work-head">
        <h1>Confirm your email</h1>
        <p>We send alerts about your entries only to an address you have confirmed.</p>
      </div>
      @if (done()) {
        <div class="notice is-positive" role="status"><p>Your address is confirmed.</p></div>
        <p><a class="button" routerLink="/account">Go to your account</a></p>
      } @else if (!token()) {
        <div class="notice is-caution" role="alert">
          <p>This link is not complete. Open the link in your email again.</p>
        </div>
      } @else if (auth.loaded() && !auth.signedIn()) {
        <div class="notice is-caution">
          <p>Sign in with the account that added this address. Then open the link in your email again.</p>
          <p><a class="button button-primary" routerLink="/sign-in" [queryParams]="{ returnTo: '/account' }">Sign in</a></p>
        </div>
      } @else {
        @if (problem()) {
          <div class="notice is-danger" role="alert">
            <p>{{ problem() }}</p>
            <p>You are signed in as {{ auth.account()?.name }}. The link works only for the account that added the address.</p>
          </div>
        }
        <p>
          <button type="button" class="button button-primary" [disabled]="busy()" (click)="confirm()">
            Confirm this address
          </button>
        </p>
      }
    </div>
  `,
})
export class ConfirmEmail implements OnInit {
  private readonly api = inject(AccountApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthStore);
  protected readonly token = signal('');
  protected readonly done = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal('');

  ngOnInit(): void {
    this.token.set(new URLSearchParams(this.route.snapshot.fragment ?? '').get('token') ?? '');
    if (this.token()) void this.router.navigate([], { replaceUrl: true });
  }

  protected async confirm(): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await firstValueFrom(this.api.confirmEmail(this.token()));
      this.token.set('');
      this.done.set(true);
      void this.auth.refresh();
    } catch (error) {
      this.problem.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
