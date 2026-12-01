import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StateTag } from '../../shared/state-tag';

@Component({
  selector: 'app-help',
  imports: [RouterLink, StateTag],
  templateUrl: './help.html',
  styles: `
    .states {
      max-width: var(--measure);
    }

    .states > div {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-1) var(--space-4);
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--dome-border);
    }

    dd {
      margin: 0;
    }

    @media (min-width: 576px) {
      .states > div {
        grid-template-columns: 10rem minmax(0, 1fr);
      }
    }
  `,
})
export class Help {
  /** Decision 0007. */
  protected readonly states = [
    { state: 'draft', text: 'You can edit it, and a reviewer can return it to you here with a message.' },
    { state: 'submitted', text: 'A curator or DOME admin is reviewing it.' },
    { state: 'rejected', text: 'A reviewer decided not to release it.' },
    { state: 'published', text: 'It is public and has an address to cite.' },
  ];
}
