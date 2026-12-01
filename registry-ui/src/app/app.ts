import { DOCUMENT } from '@angular/common';
import { Component, Type, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgComponentOutlet } from '@angular/common';
import { NavigationEnd, NavigationError, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { devPanel } from '../environments/dev-tools';
import { Announcer } from './core/announcer';
import { AuthStore } from './core/auth/auth.store';
import { SubmitSession } from './pages/submit/submit-session';
import { Footer } from './shell/footer';
import { Header } from './shell/header';

/** Waits before each look for the site. An update takes a few seconds. */
const LOOKS_MS = [0, 1000, 2000, 3000];
const LOOK_TIMEOUT_MS = 4000;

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
  private readonly submitting = inject(SubmitSession);
  /** Set only in the example data build. */
  protected readonly panel = signal<Type<unknown> | null>(devPanel);
  /** The address of a page whose code did not load: the connection broke, or the site was updated. */
  protected readonly failed = signal('');
  private lastPath: string | null = null;
  /** Counts moves between pages, so that a newer click ends an older recovery. */
  private move = 0;

  constructor() {
    void this.auth.ready();
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe((e) => this.moveFocus(e.urlAfterRedirects));
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e instanceof NavigationStart) {
        this.move++;
        this.failed.set('');
      }
      if (e instanceof NavigationError) void this.recover(e.url);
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

  /**
   * A tab that stayed open over an update asks for code that is gone, so the page is loaded in full.
   * Never on the first page of a load, which would repeat for ever, and never while the files of a
   * submission are held in memory. Without an answer from the site the person keeps this page.
   */
  private async recover(url: string): Promise<void> {
    const move = this.move;
    if (this.lastPath !== null && !this.submitting.pdfs().length) {
      for (const wait of LOOKS_MS) {
        if (wait) await new Promise((done) => setTimeout(done, wait));
        const there = await siteAnswers();
        if (move !== this.move) return;
        if (there) return this.load(url);
      }
    }
    this.failed.set(url);
    this.announcer.say('This page did not load.');
  }

  /** A full load fetches the current version of the site. */
  protected reload(): void {
    this.load(this.failed());
  }

  private load(url: string): void {
    this.document.defaultView?.location.assign(url);
  }

  protected skip(event: Event): void {
    event.preventDefault();
    const main = this.document.getElementById('main');
    main?.focus();
    main?.scrollIntoView();
  }
}

async function siteAnswers(): Promise<boolean> {
  try {
    const options = { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(LOOK_TIMEOUT_MS) } as const;
    return (await fetch('/index.html', options)).ok;
  } catch {
    return false;
  }
}
