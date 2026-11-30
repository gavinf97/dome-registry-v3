import { Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AccountApi } from '../core/api/account.api';
import { errorMessage } from '../core/api/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { NameAsked } from '../core/auth/name-asked';
import { Announcer } from '../core/announcer';

/** Asks whether to show the person's name. Either answer is fine and can be changed later. */
@Component({
  selector: 'app-name-choice',
  template: `
    <section class="notice" aria-labelledby="name-choice">
      <p class="field-label" id="name-choice">Show your name?</p>
      <p>
        Your name is hidden now. Public pages say "A registered user" for what you write and review.
        You can show "{{ auth.account()?.name }}"{{ auth.account()?.orcid ? ' and your ORCID iD' : '' }} instead.
      </p>
      @if (problem()) {
        <p class="field-error" role="alert">{{ problem() }}</p>
      }
      <p class="button-row">
        <button type="button" class="button button-small" id="show-name-yes" [disabled]="busy()" (click)="choose(true)">
          Show my name
        </button>
        <button type="button" class="button button-small" [disabled]="busy()" (click)="choose(false)">
          Keep it hidden
        </button>
      </p>
      <p class="muted small">You can change this on your account page at any time.</p>
    </section>
  `,
})
export class NameChoice {
  protected readonly auth = inject(AuthStore);
  private readonly api = inject(AccountApi);
  private readonly asked = inject(NameAsked);
  private readonly announcer = inject(Announcer);
  protected readonly busy = signal(false);
  protected readonly problem = signal('');

  protected async choose(show: boolean): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      if (show) {
        await firstValueFrom(this.api.update({ showName: true }));
        await this.auth.refresh();
      }
      this.asked.done();
      this.announcer.say(show ? 'Your name will be shown' : 'Your name stays hidden');
    } catch (error) {
      this.problem.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
