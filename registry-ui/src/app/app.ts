import { DOCUMENT } from '@angular/common';
import { Component, Type, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgComponentOutlet } from '@angular/common';
import { NavigationEnd, NavigationError, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { devPanel } from '../environments/dev-tools';
import { Announcer } from './core/announcer';
import { AuthStore } from './core/auth/auth.store';
import { Footer } from './shell/footer';
import { Header } from './shell/header';

@Component({
  selector: 'app-root',
  imports: [Footer, Header, NgComponentOutlet, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly announcer = inject(Announcer);
  protected readonly auth = inject(AuthStore);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  /** Set only in the example data build. */
  protected readonly panel = signal<Type<unknown> | null>(devPanel);
  /** The address of a page whose code did not load: the connection broke, or the site was updated. */
  protected readonly failed = signal('');
  private lastPath: string | null = null;

  constructor() {
    void this.auth.ready();
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe((e) => this.moveFocus(e.urlAfterRedirects));
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e instanceof NavigationStart) this.failed.set('');
      if (e instanceof NavigationError) {
        this.failed.set(e.url);
        this.announcer.say('This page did not load.');
      }
    });
  }

  /** A new page starts at its content. A filter or a tab on the same page keeps focus where it is. */
  private moveFocus(url: string): void {
    const path = url.split(/[?#]/)[0];
    const first = this.lastPath === null;
    const changed = path !== this.lastPath;
    this.lastPath = path;
    if (first || !changed || url.includes('#')) return;
    this.document.getElementById('main')?.focus({ preventScroll: true });
  }

  /** A full load fetches the current version of the site. */
  protected reload(): void {
    this.document.defaultView?.location.assign(this.failed());
  }

  protected skip(event: Event): void {
    event.preventDefault();
    const main = this.document.getElementById('main');
    main?.focus();
    main?.scrollIntoView();
  }
}
