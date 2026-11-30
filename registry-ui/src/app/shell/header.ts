import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { errorMessage } from '../core/api/api-error';
import { Announcer } from '../core/announcer';
import { AuthStore } from '../core/auth/auth.store';

interface NavLink {
  path: string;
  label: string;
}

@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './header.html',
  styleUrl: './header.scss',
  host: { '(document:keydown.escape)': 'closeAll(true)', '(document:click)': 'clickedOutside($event)' },
})
export class Header {
  protected readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly accountButton = viewChild<ElementRef<HTMLButtonElement>>('accountButton');
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');

  protected readonly menuOpen = signal(false);
  protected readonly accountOpen = signal(false);

  protected readonly links: NavLink[] = [
    { path: '/browse', label: 'Browse' },
    { path: '/submit', label: 'Submit' },
    { path: '/journals', label: 'Journals' },
    { path: '/statistics', label: 'Statistics' },
    { path: '/about', label: 'About' },
    { path: '/help', label: 'Help' },
  ];

  protected readonly accountLinks = computed<NavLink[]>(() => {
    const account = this.auth.account();
    if (!account) return [];
    return [
      { path: '/my-entries', label: 'My entries' },
      { path: '/account', label: 'Account' },
      ...(this.auth.reviews() ? [{ path: '/queue', label: 'Review queue' }] : []),
      ...account.curatorOf.map((j) => ({ path: `/journals/${j.id}/team`, label: j.name })),
      ...(account.isAdmin ? [{ path: '/admin', label: 'Administration' }] : []),
    ];
  });

  constructor() {
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => this.closeAll());
  }

  protected returnTo(): Record<string, string> {
    const url = this.router.url;
    return url.startsWith('/sign-in') ? {} : { returnTo: url };
  }

  protected closeAll(returnFocus = false): void {
    if (returnFocus && this.accountOpen()) this.accountButton()?.nativeElement.focus();
    if (returnFocus && this.menuOpen()) this.menuButton()?.nativeElement.focus();
    this.accountOpen.set(false);
    this.menuOpen.set(false);
  }

  protected clickedOutside(event: Event): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.closeAll();
  }

  protected async signOut(): Promise<void> {
    try {
      await this.auth.signOut();
      this.closeAll();
      await this.router.navigateByUrl('/');
      this.announcer.say('You are signed out');
    } catch (error) {
      this.announcer.say(errorMessage(error));
    }
  }
}
