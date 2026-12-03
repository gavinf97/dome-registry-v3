import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AccountApi } from '../../core/api/account.api';
import { errorMessage } from '../../core/api/api-error';
import { DuplicateRef, DuplicateRelation } from '../../core/api/types';
import { val } from '../../core/dom';

let next = 0;

/**
 * Other entries for the same paper, each with what the person can do: edit their own, claim one
 * that matches their ORCID iD, or ask an admin to take it over. Decision 0009.
 */
@Component({
  selector: 'app-duplicate-notice',
  imports: [RouterLink],
  template: `
    <div class="notice is-caution">
      <h3>{{ heading() }}</h3>
      @if (lead()) {
        <p>{{ lead() }}</p>
      }
      <ul class="others">
        @for (d of shown(); track d.id) {
          <li>
            <a [routerLink]="['/review', d.id]" target="_blank">{{ d.title }} <i class="icon icon-common icon-external-link-alt new-tab" aria-hidden="true"></i><span class="visually-hidden"> (opens in a new tab)</span></a>
            @if (actions()) {
              <div class="action">
                @switch (d.relation) {
                  @case ('own') {
                    <a class="button button-small" [routerLink]="['/submit', d.id]">Edit this entry</a>
                  }
                  @case ('claimable') {
                    <button type="button" class="button button-small" [disabled]="busy() === d.id" (click)="claim(d.id)">Claim this entry</button>
                  }
                  @default {
                    @if (asked().has(d.id)) {
                      <p role="status">Request sent, and your account page shows when an admin answers</p>
                    } @else if (asking() === d.id) {
                      <form (submit)="ask($event, d.id)">
                        <div class="field">
                          <label [for]="uid + '-message'">Message for the DOME admins (optional)</label>
                          <p class="field-help" [id]="uid + '-help'">Say how you are connected to the paper, for example as its first author</p>
                          <textarea
                            [id]="uid + '-message'"
                            class="input"
                            rows="3"
                            maxlength="1000"
                            [attr.aria-describedby]="uid + '-help'"
                            [value]="message()"
                            (input)="message.set(val($event))"
                          ></textarea>
                        </div>
                        <div class="button-row">
                          <button type="submit" class="button button-small" [disabled]="busy() === d.id">Send request</button>
                          <button type="button" class="link-button" (click)="asking.set(null)">Cancel</button>
                        </div>
                      </form>
                    } @else {
                      <button type="button" class="button button-small" (click)="open(d.id)">Ask to take over this entry</button>
                    }
                  }
                }
              </div>
            }
            @if (problem()?.id === d.id) {
              <p class="field-error" role="alert">{{ problem()?.text }}</p>
            }
          </li>
        }
      </ul>
      <ng-content />
    </div>
  `,
  styles: `
    .others {
      padding-left: var(--space-4);
    }
    .others > li + li {
      margin-top: var(--space-3);
    }
    .action {
      margin-top: var(--space-2);
    }
    .action form {
      max-width: 40rem;
    }
  `,
})
export class DuplicateNotice {
  private readonly account = inject(AccountApi);
  readonly duplicates = input.required<DuplicateRef[]>();
  readonly heading = input('This paper may already have an entry');
  readonly lead = input('');
  /** False shows the links only. */
  readonly actions = input(true);

  protected readonly uid = `duplicate-${++next}`;
  protected readonly val = val;
  /** Entries claimed on this page, which are now the person's own. */
  private readonly claimed = signal<ReadonlySet<string>>(new Set());
  protected readonly asked = signal<ReadonlySet<string>>(new Set());
  protected readonly asking = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);
  protected readonly message = signal('');
  protected readonly problem = signal<{ id: string; text: string } | null>(null);

  protected readonly shown = computed(() =>
    this.duplicates().map((d) => ({
      ...d,
      relation: (this.claimed().has(d.id) ? 'own' : d.relation) as DuplicateRelation,
    })),
  );

  protected open(id: string): void {
    this.problem.set(null);
    this.message.set('');
    this.asking.set(id);
  }

  protected async claim(id: string): Promise<void> {
    this.problem.set(null);
    this.busy.set(id);
    try {
      const result = await firstValueFrom(this.account.claim([id]));
      if (result.claimed.includes(id)) this.claimed.update((s) => new Set([...s, id]));
      else this.problem.set({ id, text: 'This entry could not be claimed, so ask to take it over instead.' });
    } catch (error) {
      this.problem.set({ id, text: errorMessage(error) });
    } finally {
      this.busy.set(null);
    }
  }

  protected async ask(event: Event, id: string): Promise<void> {
    event.preventDefault();
    this.problem.set(null);
    this.busy.set(id);
    try {
      await firstValueFrom(this.account.askToTakeOver(id, this.message()));
      this.asked.update((s) => new Set([...s, id]));
      this.asking.set(null);
    } catch (error) {
      this.problem.set({ id, text: errorMessage(error) });
    } finally {
      this.busy.set(null);
    }
  }
}
