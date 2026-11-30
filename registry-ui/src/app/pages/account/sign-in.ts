import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { AccountApi } from '../../core/api/account.api';
import { AuthStore, localPath } from '../../core/auth/auth.store';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';

@Component({
  selector: 'app-sign-in',
  imports: [LoadError, Loading, RouterLink],
  template: `
    <div class="page">
      <div class="page-head">
        <h1>Sign in</h1>
        <p>You need an account to write or review entries. Reading is open to everyone.</p>
      </div>
      <div class="box">
        @if (auth.account(); as account) {
          <p>You are signed in as {{ account.name }}.</p>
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
              <a routerLink="/privacy">How we use your data</a>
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
  protected readonly target = computed(() => localPath(this.returnTo()));
  protected readonly providers = rxResource({ stream: () => this.api.providers() });
}
