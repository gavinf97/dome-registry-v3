import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink],
  template: `
    <div class="page">
      <div class="work-head">
        <h1>Page not found</h1>
        <p>There is no page at this address. The link may be old, or it may have a typing error.</p>
      </div>
      <p class="button-row">
        <a class="button button-primary" routerLink="/browse">Browse entries</a>
        <a class="button" routerLink="/">Go to the home page</a>
      </p>
    </div>
  `,
})
export class NotFound {}
