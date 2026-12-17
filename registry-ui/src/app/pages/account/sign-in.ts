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
                  @if (provider.id === 'lslogin') {
                    <!-- The official button of LS Login, which has its own border and ground. -->
                    <button type="button" class="ls-login" (click)="auth.signIn(provider.id, target())">
                      <img src="assets/logos/ls-login.webp" alt="Continue with LS Login" width="450" height="100" />
                    </button>
                  } @else {
                    <button type="button" class="button wide" (click)="auth.signIn(provider.id, target())">
                      Continue with {{ provider.label }}
                    </button>
                  }
                </li>
              }
            </ul>
          } @else {
            <div class="empty"><p>No login service is available, please try again later.</p></div>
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
    /* The box stands in the middle of the space between the title and the footer. */
    :host,
    .page {
      display: flex;
      flex: 1;
      flex-direction: column;
    }
    .page {
      padding-bottom: 0;
    }
    .page-head {
      margin-bottom: 0;
    }
    .box {
      width: 100%;
      max-width: 26rem;
      margin: auto;
      padding-block: var(--space-7);
    }
    .box > :last-child {
      margin-bottom: 0;
    }
    .plain-list {
      display: grid;
      gap: var(--space-3);
    }
    .wide {
      width: 100%;
    }
    .ls-login {
      display: block;
      width: 200px;
      margin: 0 auto;
      padding: 0;
      border: 0;
      border-radius: var(--radius-card);
      background: none;
      cursor: pointer;
    }
    .ls-login:hover {
      box-shadow: 0 0 0 2px var(--dome-navy);
    }
    .ls-login img {
      display: block;
      width: 100%;
      height: auto;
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
