import { Component, input } from '@angular/core';
import { JournalRef } from '../../core/api/types';

/** What a person may do, in words with an icon. */
@Component({
  selector: 'app-role-marks',
  template: `
    @if (admin() || curatorOf().length) {
      <ul>
        @if (admin()) {
          <li class="is-admin"><i class="icon icon-common icon-shield-alt" aria-hidden="true"></i>DOME admin</li>
        }
        @for (journal of curatorOf(); track journal.id) {
          <li><i class="icon icon-common icon-file-signature" aria-hidden="true"></i>Curator of {{ journal.name }}</li>
        }
      </ul>
    } @else if (none()) {
      <span class="muted">{{ none() }}</span>
    }
  `,
  styles: `
    ul {
      display: grid;
      gap: var(--space-1);
      max-width: none;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: 20px minmax(0, 1fr);
      align-items: baseline;
      gap: var(--space-2);
      margin: 0;
      color: var(--dome-navy);
      line-height: 1.35;
    }
    .is-admin {
      font-weight: 700;
    }
    :host(.on-navy) {
      li,
      .muted {
        color: var(--dome-pale);
      }
      .icon {
        color: var(--dome-orange);
      }
    }
    .icon {
      color: var(--dome-orange-dark);
      text-align: center;
    }
  `,
})
export class RoleMarks {
  readonly admin = input(false);
  readonly curatorOf = input<readonly JournalRef[]>([]);
  /** Words for a person without a role. */
  readonly none = input('');
}
