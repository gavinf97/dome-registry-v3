import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { CopilotApi } from '../../core/api/copilot.api';
import { EntriesApi } from '../../core/api/entries.api';
import { MyEntry } from '../../core/api/types';
import { AuthStore } from '../../core/auth/auth.store';
import { isUntouched } from '../../core/editor/draft-answers';
import { AboutCopilot } from '../../shared/about-copilot';
import { CopilotBanner } from '../../shared/copilot-banner';
import { InfoTip } from '../../shared/info-tip';
import { Setup } from './setup';
import { Steps } from './steps';
import { StartedRun } from './submit-session';

const DRAFTS = 4;

interface DraftRow {
  entry: MyEntry;
  returned: boolean;
  /** Where to go on: the setup when it has no answer yet. */
  link: string[];
}

/** The one page where a submission is set up. The entry is made when it starts. */
@Component({
  selector: 'app-submit',
  imports: [AboutCopilot, CopilotBanner, DatePipe, InfoTip, RouterLink, Setup, Steps],
  templateUrl: './submit.html',
  styleUrl: './submit.scss',
})
export class Submit {
  private readonly api = inject(EntriesApi);
  private readonly copilot = inject(CopilotApi);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthStore);

  protected readonly drafts = rxResource({
    params: () => this.auth.signedIn(),
    stream: ({ params }) => (params ? this.latestDrafts() : of([])),
  });

  /** Only to name the model. The page works without it. */
  protected readonly options = rxResource({
    params: () => this.auth.signedIn(),
    stream: ({ params }) => (params ? this.copilot.options().pipe(catchError(() => of(undefined))) : of(undefined)),
  });

  /** The list does not say that a reviewer sent an entry back, so each of the few is asked. */
  private latestDrafts(): Observable<DraftRow[]> {
    const row = (entry: MyEntry): Observable<DraftRow> =>
      this.api.working(entry.id).pipe(
        map((copy) => ({
          entry,
          returned: !!copy.returned,
          link: !copy.returned && isUntouched(copy) ? ['/submit', entry.id, 'copilot'] : ['/submit', entry.id],
        })),
        catchError(() => of({ entry, returned: false, link: ['/submit', entry.id] })),
      );
    return this.api
      .mine({ state: 'draft', limit: DRAFTS })
      .pipe(switchMap(({ items }) => (items.length ? forkJoin(items.map(row)) : of([]))));
  }

  protected open(run: StartedRun): void {
    void this.router.navigate(['/submit', run.entryId, 'copilot']);
  }
}
