import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { AccountApi } from '../../core/api/account.api';
import { AuthStore, localPath } from '../../core/auth/auth.store';
import { loginProblem } from '../../core/auth/login-problems';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';

@Component({
  selector: 'app-sign-in',
  imports: [LoadError, Loading, RouterLink],
  template: `
    <div class="page">
      <div class="page-head">
        <h1>{{ toSubmit() ? 'Sign in to submit' : 'Sign in' }}</h1>
        <p>
          {{
            toSubmit()
              ? 'Sign in first, then add your paper. Your draft is kept in your account.'
              : 'You need an account to write or review entries. Reading is open to everyone.'
          }}
        </p>
      </div>
      <div class="box">
        @if (problem()) {
          <div class="notice is-caution" role="alert"><p>{{ problem() }}</p></div>
        }
        @if (auth.account(); as account) {
          @if (problem()) {
            <p>You are still signed in as {{ account.name }}. <a routerLink="/account">Go to your account</a></p>
          }
        }
        @if (auth.account() && !problem()) {
          <p>You are signed in as {{ auth.account()?.name }}.</p>
          <p><a class="button button-primary" [routerLink]="target()">Continue</a></p>
        } @else if (providers.hasValue()) {
          @if (providers.value().length) {
            <ul class="plain-list">
              @for (provider of providers.value(); track provider.id) {
                <li>
                  <button type="button" class="button wide" (click)="auth.signIn(provider.id, target())">
                    Continue with {{ provider.label }}
                  </button>
                </li>
              }
            </ul>
            <p class="muted small">
              You go to the login service and come back here. The Registry never sees your password.
              The first time you sign in, an account is made for you.
            </p>
            <p class="muted small">
              If you wrote entries in the earlier Registry, sign in with ORCID to claim them.
              <a routerLink="/about/privacy">How we use your data</a>
            </p>
          } @else {
            <div class="empty"><p>No login service is set up at the moment. Try again later.</p></div>
          }
        } @else if (providers.error()) {
          <app-load-error [error]="providers.error()" (retry)="providers.reload()" />
        } @else {
          <app-loading label="Loading the login services" [count]="1" />
        }
      </div>
    </div>
  `,
  styles: `
    .box {
      max-width: 26rem;
      margin: 0 auto;
    }
    .wide {
      width: 100%;
      margin-bottom: var(--space-3);
    }
    .plain-list {
      margin-bottom: var(--space-4);
    }
  `,
})
export class SignIn {
  protected readonly auth = inject(AuthStore);
  private readonly api = inject(AccountApi);
  readonly returnTo = input<string>();
  readonly error = input<string>();
  protected readonly problem = computed(() => loginProblem(this.error()));
  /** After "sign in again" the person wants to be back where they add a login. */
  protected readonly target = computed(() =>
    localPath(this.returnTo() ?? (this.error() === 'sign_in_again' ? '/account' : '/')),
  );
  protected readonly toSubmit = computed(() => /^\/submit(?:[/?#]|$)/.test(this.target()));
  protected readonly providers = rxResource({ stream: () => this.api.providers() });
}
