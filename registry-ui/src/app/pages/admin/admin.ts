import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AdminDesk } from './desk';

/** The parts of the administration, as links above the head of each part. */
@Component({
  selector: 'app-admin',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  providers: [AdminDesk],
  template: `
    <nav aria-label="Administration">
      <ul>
        @for (link of links(); track link.path) {
          <li>
            <a [routerLink]="link.path" routerLinkActive="is-active" ariaCurrentWhenActive="page">
              <i class="icon icon-common" [class]="'icon-' + link.icon" aria-hidden="true"></i>
              <span
                >{{ link.label }}
                @if (link.count) {
                  <span class="count">{{ link.count }}<span class="visually-hidden"> open</span></span>
                }
              </span>
            </a>
          </li>
        }
      </ul>
    </nav>
    <router-outlet />
  `,
  styles: `
    nav {
      border-bottom: 1px solid var(--dome-border);
      background: var(--dome-surface);
    }
    ul {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      max-width: 1200px;
      margin: 0 auto;
      padding: 0;
      list-style: none;
    }
    @media (min-width: 576px) {
      ul {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
    @media (min-width: 992px) {
      ul {
        display: flex;
      }
      li {
        flex: 1 1 auto;
      }
    }
    a {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      height: 100%;
      min-height: 48px;
      padding: var(--space-2) var(--space-4);
      color: var(--dome-navy);
      font-size: var(--text-sm);
      font-weight: 700;
      line-height: 1.25;
      text-decoration: none;
      outline-offset: -4px;
    }
    @media (min-width: 992px) {
      a {
        justify-content: center;
        font-size: var(--text-md);
      }
    }
    a:hover {
      background: var(--dome-navy-tint);
      color: var(--dome-navy);
    }
    a.is-active {
      --dome-focus: var(--dome-navy-deep);

      background: var(--dome-orange);
      color: var(--dome-navy-deep);
    }
    .icon {
      flex: none;
      color: var(--icon-on-light, var(--dome-navy));
    }
    .is-active .icon {
      color: inherit;
    }
    .count {
      display: inline-block;
      min-width: 24px;
      margin-left: var(--space-1);
      padding: 0 var(--space-1);
      border-radius: 12px;
      background: var(--dome-navy);
      color: var(--dome-surface);
      font-size: var(--text-sm);
      text-align: center;
    }
  `,
})
export class Admin {
  private readonly desk = inject(AdminDesk);
  protected readonly links = computed(() => [
    { path: 'overview', label: 'Overview', icon: 'chart-bar', count: 0 },
    { path: 'entries', label: 'Entries', icon: 'list', count: 0 },
    { path: 'accounts', label: 'Accounts', icon: 'users', count: 0 },
    { path: 'journals', label: 'Journals', icon: 'book', count: 0 },
    { path: 'requests', label: 'Journal requests', icon: 'bell', count: this.desk.openRequests() ?? 0 },
    { path: 'claims', label: 'Claim requests', icon: 'user', count: this.desk.openClaims() ?? 0 },
    { path: 'audit', label: 'Audit', icon: 'history', count: 0 },
  ]);
}
