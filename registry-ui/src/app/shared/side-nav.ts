import { Component, DestroyRef, ElementRef, afterNextRender, inject, input } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';

export interface SideNavItem {
  label: string;
  icon: string;
  route: string;
}

/** The links of one section: a list beside the page, or a strip above it on small screens. */
@Component({
  selector: 'app-side-nav',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav [attr.aria-label]="label()">
      <ul>
        @for (item of items(); track item.route) {
          <li>
            <a
              [routerLink]="item.route"
              routerLinkActive="is-active"
              [routerLinkActiveOptions]="{ exact: true }"
              ariaCurrentWhenActive="page"
            >
              <i class="icon icon-common icon-{{ item.icon }}" aria-hidden="true"></i>
              <span>{{ item.label }}</span>
            </a>
          </li>
        }
      </ul>
    </nav>
  `,
  styleUrl: './side-nav.scss',
})
export class SideNav {
  readonly items = input.required<SideNavItem[]>();
  readonly label = input.required<string>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    const router = inject(Router);
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      this.showActive();
      router.events
        .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed(destroyed))
        .subscribe(() => setTimeout(() => this.showActive()));
    });
  }

  /** On a small screen the strip scrolls sideways, so bring the current page into it. */
  private showActive(): void {
    const strip = this.host.nativeElement.querySelector('ul');
    const link = this.host.nativeElement.querySelector<HTMLElement>('[aria-current]');
    if (!strip || !link || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollLeft = link.offsetLeft - strip.offsetLeft - (strip.clientWidth - link.offsetWidth) / 2;
  }
}
