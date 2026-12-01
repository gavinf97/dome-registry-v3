import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AdminDesk } from './desk';

/** The navy bar of the News page, as links, because each part has an address of its own. */
@Component({
  selector: 'app-admin',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  providers: [AdminDesk],
  template: `
    <div class="page">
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
    </div>
  `,
  styles: `
    nav {
      --dome-focus: var(--dome-surface);

      margin-bottom: var(--space-5);
      overflow: hidden;
      border-radius: var(--radius-card);
      background: var(--dome-navy);
    }
    ul {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      margin: 0;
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
      justify-content: center;
      gap: var(--space-2);
      height: 100%;
      min-height: 52px;
      padding: var(--space-2) var(--space-3);
      color: var(--dome-surface);
      font-weight: 700;
      line-height: 1.25;
      text-decoration: none;
      outline-offset: -5px;
    }
    @media (max-width: 991px) {
      a {
        justify-content: flex-start;
      }
    }
    a:hover {
      background: var(--dome-navy-deep);
      color: var(--dome-surface);
    }
    a.is-active {
      --dome-focus: var(--dome-navy-deep);

      background: var(--dome-orange);
      color: var(--dome-navy-deep);
    }
    .icon {
      flex: none;
    }
    .count {
      display: inline-block;
      min-width: 24px;
      margin-left: var(--space-1);
      padding: 0 var(--space-1);
      border-radius: 12px;
      background: var(--dome-surface);
      color: var(--dome-navy-deep);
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
    { path: 'audit', label: 'Audit', icon: 'history', count: 0 },
  ]);
}
