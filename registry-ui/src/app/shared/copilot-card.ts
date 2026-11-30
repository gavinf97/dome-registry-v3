import { Component, input } from '@angular/core';

/** A card with the DOME Copilot logo in its head, for its messages inside other pages. */
@Component({
  selector: 'app-copilot-card',
  template: `
    <section class="banner-card" [attr.aria-label]="label()">
      <div class="banner-card-head"><img src="assets/brand/copilot.svg" alt="DOME Copilot" width="210" height="56" /></div>
      <div class="banner-card-body"><ng-content /></div>
    </section>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--space-5);
    }

    .banner-card {
      height: auto;
    }

    img {
      width: 210px;
      max-width: 100%;
      height: auto;
    }
  `,
})
export class CopilotCard {
  readonly label = input('DOME Copilot');
}
