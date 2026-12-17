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
  /** Pages of the same group that have an address of their own. */
  also?: string[];
  /** The first link of a new group in the account menu, with the name of the group. */
  group?: string;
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
    { path: '/download', label: 'Download' },
    { path: '/journals', label: 'Journals' },
    { path: '/trends', label: 'Trends' },
    { path: '/about', label: 'About', also: ['/agent-skill'] },
    { path: '/help', label: 'Help', also: ['/guidelines'] },
    { path: '/news', label: 'News & Events' },
  ];

  protected readonly accountLinks = computed<NavLink[]>(() => {
    const account = this.auth.account();
    if (!account) return [];
    const roles: NavLink[] = [
      ...(this.auth.reviews() ? [{ path: '/queue', label: 'Review queue' }] : []),
      ...account.curatorOf.map((j) => ({ path: `/journals/${j.id}/team`, label: j.name })),
      ...(account.isAdmin ? [{ path: '/admin', label: 'Administration' }] : []),
    ];
    return [
      { path: '/my-entries', label: 'My entries' },
      { path: '/account', label: 'Account' },
      ...roles.map((link, i) => (i ? link : { ...link, group: account.isAdmin ? 'DOME admin' : 'Journal review' })),
    ];
  });

  private readonly path = signal('');

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe((e) => {
      this.path.set(e.urlAfterRedirects.split(/[?#]/)[0]);
      this.closeAll();
    });
  }

  /** True on the page itself and on every page of its group. */
  protected inGroup(link: NavLink): boolean {
    return [link.path, ...(link.also ?? [])].some((p) => this.path() === p || this.path().startsWith(`${p}/`));
  }

  protected current(link: NavLink): 'page' | 'true' | null {
    if (this.path() === link.path) return 'page';
    return this.inGroup(link) ? 'true' : null;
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
