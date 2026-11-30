import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-admin',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="page">
      <nav aria-label="Administration">
        <ul>
          @for (link of links; track link.path) {
            <li>
              <a [routerLink]="link.path" routerLinkActive="is-active" ariaCurrentWhenActive="page">{{ link.label }}</a>
            </li>
          }
          <li><a routerLink="/queue">Review queue</a></li>
        </ul>
      </nav>
      <router-outlet />
    </div>
  `,
  styles: `
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-5);
      margin: 0 0 var(--space-6);
      padding: 0;
      border-bottom: 1px solid var(--dome-border);
      list-style: none;
    }
    a {
      display: inline-block;
      margin-bottom: -1px;
      padding: var(--space-2) 0;
      border-bottom: 3px solid transparent;
      color: var(--dome-muted);
      font-weight: 700;
      text-decoration: none;
    }
    a:hover {
      color: var(--dome-navy);
    }
    a.is-active {
      border-bottom-color: var(--dome-orange);
      color: var(--dome-navy);
    }
  `,
})
export class Admin {
  protected readonly links = [
    { path: 'accounts', label: 'Accounts' },
    { path: 'journals', label: 'Journals' },
    { path: 'requests', label: 'Journal requests' },
    { path: 'audit', label: 'Audit' },
  ];
}
