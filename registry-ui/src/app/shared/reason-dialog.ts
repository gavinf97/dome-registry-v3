import { Component, computed, signal, viewChild } from '@angular/core';
import { errorMessage } from '../core/api/api-error';
import { checked, val } from '../core/dom';
import { Dialog } from './dialog';

export interface ReasonRequest {
  heading: string;
  /** What happens next, and who is told. */
  explain: string;
  /** Leave out to ask for a plain confirmation. */
  reasonLabel?: string;
  reasonHelp?: string;
  reasonOptional?: boolean;
  /** Text the box starts with, which the person can change. */
  reasonStart?: string;
  /** One of these has to be chosen as well. */
  choices?: { label: string; options: { value: string; label: string; help: string }[] };
  confirm: string;
  danger?: boolean;
  /** The person must type this before the button works. */
  typed?: string;
  /** A box to tick as well, for example "I have read the report". */
  tick?: string;
  run: (reason: string, choice: string) => Promise<void>;
}

/** Every action that needs a reason uses this, so reasons are asked for in one way. */
@Component({
  selector: 'app-reason-dialog',
  imports: [Dialog],
  template: `
    <app-dialog [heading]="request()?.heading ?? ''">
      @if (request(); as r) {
        <form (submit)="send($event)">
          <p>{{ r.explain }}</p>
          @if (r.choices; as c) {
            <fieldset class="field">
              <legend>{{ c.label }}</legend>
              @for (o of c.options; track o.value) {
                <div class="choice">
                  <input
                    type="radio"
                    name="reason-choice"
                    [id]="'reason-choice-' + o.value"
                    [checked]="choice() === o.value"
                    (change)="choice.set(o.value)"
                  />
                  <label [for]="'reason-choice-' + o.value">{{ o.label }}</label>
                  <p class="field-help">{{ o.help }}</p>
                </div>
              }
            </fieldset>
          }
          @if (r.reasonLabel) {
            <div class="field">
              <label for="reason-text">{{ r.reasonLabel }}@if (r.reasonOptional) { (optional)}</label>
              @if (r.reasonHelp) {
                <p class="field-help" id="reason-help">{{ r.reasonHelp }}</p>
              }
              <textarea
                id="reason-text"
                class="input"
                rows="4"
                [value]="reason()"
                (input)="reason.set(val($event))"
                [attr.aria-describedby]="r.reasonHelp ? 'reason-help' : null"
              ></textarea>
            </div>
          }
          @if (r.typed) {
            <div class="field">
              <label for="reason-typed">Type {{ r.typed }} to confirm</label>
              <input
                id="reason-typed"
                class="input input-narrow"
                autocomplete="off"
                [value]="typed()"
                (input)="typed.set(val($event))"
              />
            </div>
          }
          @if (r.tick) {
            <div class="choice">
              <input id="reason-tick" type="checkbox" [checked]="ticked()" (change)="ticked.set(checked($event))" />
              <label for="reason-tick">{{ r.tick }}</label>
            </div>
          }
          @if (problem()) {
            <p class="field-error" role="alert">{{ problem() }}</p>
          }
          <div class="button-row foot">
            <button
              type="submit"
              class="button"
              [class.button-primary]="!r.danger"
              [class.button-danger]="r.danger"
              [disabled]="!ready() || busy()"
            >
              {{ busy() ? 'Working' : r.confirm }}
            </button>
            <button type="button" class="button" (click)="cancel()">Cancel</button>
          </div>
        </form>
      }
    </app-dialog>
  `,
  styles: `
    .foot {
      margin-top: var(--space-4);
    }
  `,
})
export class ReasonDialog {
  private readonly dialog = viewChild.required(Dialog);
  protected readonly request = signal<ReasonRequest | null>(null);
  protected readonly reason = signal('');
  protected readonly choice = signal('');
  protected readonly typed = signal('');
  protected readonly ticked = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly val = val;
  protected readonly checked = checked;

  protected readonly ready = computed(() => {
    const r = this.request();
    if (!r || (r.choices && !this.choice())) return false;
    if (r.reasonLabel && !r.reasonOptional && !this.reason().trim()) return false;
    if (r.typed && this.typed().trim() !== r.typed) return false;
    return !r.tick || this.ticked();
  });

  ask(request: ReasonRequest): void {
    this.request.set(request);
    this.reason.set(request.reasonStart ?? '');
    this.choice.set('');
    this.typed.set('');
    this.ticked.set(false);
    this.problem.set('');
    this.dialog().open();
  }

  protected cancel(): void {
    this.dialog().close();
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    const request = this.request();
    if (!request || !this.ready() || this.busy()) return;
    this.busy.set(true);
    this.problem.set('');
    try {
      await request.run(this.reason().trim(), this.choice());
      this.dialog().close();
    } catch (error) {
      this.problem.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
