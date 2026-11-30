import { Component, effect, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { ReviewApi } from '../../core/api/review.api';
import { plural } from '../../core/dome/labels';
import { RegistryTitle } from '../../core/title.strategy';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { QueueList } from '../queue/queue-list';

/** What the curators of one journal see: what waits, what was published, and who is in the team. */
@Component({
  selector: 'app-team',
  imports: [LoadError, Loading, QueueList, RouterLink],
  template: `
    <div class="page">
      @if (journal.hasValue()) {
        @let j = journal.value();
        <div class="work-head">
          <h1>{{ j.name }}</h1>
          <p>Work for the journal team. Only entries of this journal are shown.</p>
        </div>
        <div class="with-aside">
          <div>
            <section aria-labelledby="open">
              <h2 id="open" class="section-heading">Waiting for review</h2>
              @if (waiting.hasValue()) {
                @if (waiting.value().items.length) {
                  <app-queue-list [items]="waiting.value().items" />
                  @if (waiting.value().total > waiting.value().items.length) {
                    <p class="more">
                      <a routerLink="/queue" [queryParams]="{ journal: j.id }">See all {{ waiting.value().total }}</a>
                    </p>
                  }
                } @else {
                  <div class="empty"><p>No entry of this journal is waiting.</p></div>
                }
              } @else if (waiting.error()) {
                <app-load-error [error]="waiting.error()" (retry)="waiting.reload()" />
              } @else {
                <app-loading label="Loading the queue" />
              }
            </section>
            <hr class="section-divider" />
            <section aria-labelledby="sent-back">
              <h2 id="sent-back" class="section-heading">Waiting for the author</h2>
              @if (returned.hasValue()) {
                @if (returned.value().items.length) {
                  <app-queue-list [items]="returned.value().items" />
                } @else {
                  <div class="empty"><p>No entry is with its author for changes.</p></div>
                }
              } @else if (returned.error()) {
                <app-load-error [error]="returned.error()" (retry)="returned.reload()" />
              }
            </section>
          </div>
          <aside aria-label="Team">
            <div class="aside-block">
              <h2>Curators</h2>
              @if (j.curators?.length) {
                <ul class="plain-list">
                  @for (person of j.curators; track person.id) {
                    <li>{{ person.name }}</li>
                  }
                </ul>
              }
              <p class="muted small">A DOME admin adds and removes curators. Curators who hide their name are not listed.</p>
            </div>
            <div class="aside-block">
              <h2>Published</h2>
              <p>
                <a [routerLink]="['/journals', j.id]">{{ plural(j.entries, 'published entry', 'published entries') }}</a>
              </p>
            </div>
            <div class="aside-block">
              <h2>Alerts</h2>
              <p class="small">Choose how often we write to you on your <a routerLink="/account">account page</a>.</p>
            </div>
          </aside>
        </div>
      } @else if (journal.error()) {
        <h1>Journal team</h1>
        <app-load-error [error]="journal.error()" (retry)="journal.reload()" />
      } @else {
        <h1 class="visually-hidden">Journal team</h1>
        <app-loading label="Loading the journal" />
      }
    </div>
  `,
  styles: `
    .more {
      margin-top: var(--space-4);
    }
  `,
})
export class Team {
  private readonly entries = inject(EntriesApi);
  private readonly review = inject(ReviewApi);
  private readonly title = inject(RegistryTitle);
  readonly id = input.required<string>();
  protected readonly plural = plural;

  protected readonly journal = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.entries.journal(params),
  });
  protected readonly waiting = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.review.queue({ journal: params, state: 'submitted', limit: 10 }),
  });
  protected readonly returned = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.review.queue({ journal: params, state: 'changes_requested', limit: 10 }),
  });

  constructor() {
    effect(() => {
      if (this.journal.hasValue()) this.title.set(`${this.journal.value().name} team`);
    });
  }
}
