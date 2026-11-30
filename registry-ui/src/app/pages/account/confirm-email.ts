import { Component, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AccountApi } from '../../core/api/account.api';
import { errorMessage } from '../../core/api/api-error';
import { AuthStore } from '../../core/auth/auth.store';

/** Opened from the link in the email. Asks for a press, so a mail scanner cannot confirm it. */
@Component({
  selector: 'app-confirm-email',
  imports: [RouterLink],
  template: `
    <div class="page">
      <div class="work-head">
        <h1>Confirm your email</h1>
        <p>We send alerts about your entries only to an address you have confirmed.</p>
      </div>
      @if (!token()) {
        <div class="notice is-danger" role="alert"><p>This link is incomplete. Open the link in your email again.</p></div>
      } @else if (done()) {
        <div class="notice is-positive" role="status"><p>Your address is confirmed.</p></div>
        <p><a class="button" routerLink="/account">Go to your account</a></p>
      } @else {
        @if (problem()) {
          <div class="notice is-danger" role="alert"><p>{{ problem() }}</p></div>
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
export class ConfirmEmail {
  private readonly api = inject(AccountApi);
  private readonly auth = inject(AuthStore);
  readonly token = input<string>();
  protected readonly done = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal('');

  protected async confirm(): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await firstValueFrom(this.api.confirmEmail(this.token() ?? ''));
      this.done.set(true);
      void this.auth.refresh();
    } catch (error) {
      this.problem.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
