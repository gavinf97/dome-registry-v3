import { Injectable, inject, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { AdminApi } from '../../core/api/admin.api';

/** What the tabs and the overview share. The API keeps its answer for half a minute. */
@Injectable()
export class AdminDesk {
  private readonly api = inject(AdminApi);
  readonly overview = rxResource({ stream: () => this.api.overview() });
  /** The requests page knows the number first, after a decision. */
  readonly openRequests = linkedSignal<number | null>(() =>
    this.overview.hasValue() ? this.overview.value().openJournalRequests : null,
  );
  /** The same for requests to take over an entry. */
  readonly openClaims = linkedSignal<number | null>(() =>
    this.overview.hasValue() ? this.overview.value().openClaimRequests : null,
  );
}
