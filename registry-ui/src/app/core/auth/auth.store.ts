import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AccountApi } from '../api/account.api';
import { PublicCache } from '../api/public-cache';
import { Account } from '../api/types';

/** Leaving the site to sign in. A token so that tests and the example data can replace it. */
export const LEAVE_PAGE = new InjectionToken<(url: string) => void>('LEAVE_PAGE', {
  providedIn: 'root',
  factory: () => (url) => window.location.assign(url),
});

@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly api = inject(AccountApi);
  private readonly leave = inject(LEAVE_PAGE);
  private readonly cache = inject(PublicCache);

  private readonly state = signal<Account | null>(null);
  private readonly csrf = signal('');
  readonly account = this.state.asReadonly();
  readonly csrfToken = this.csrf.asReadonly();
  /** True when the sign-in state could not be read, so the pages can say so. */
  readonly unavailable = signal(false);
  readonly loaded = signal(false);
  readonly signedIn = computed(() => this.state() !== null);
  /** Navigation hint only. Every page still follows what the server allows. */
  readonly reviews = computed(() => {
    const account = this.state();
    return !!account && (account.isAdmin || account.curatorOf.length > 0);
  });

  private pending: Promise<void> | null = null;

  ready(): Promise<void> {
    return (this.pending ??= this.refresh());
  }

  async refresh(): Promise<void> {
    try {
      const me = await firstValueFrom(this.api.me());
      if (this.loaded() && me.account?.id !== this.state()?.id) this.cache.clear();
      this.state.set(me.account);
      this.csrf.set(me.csrfToken ?? '');
      this.unavailable.set(false);
    } catch {
      this.unavailable.set(true);
    } finally {
      this.loaded.set(true);
    }
  }

  signIn(provider: string, returnTo: string): void {
    this.leave(`/api/auth/login/${encodeURIComponent(provider)}?returnTo=${encodeURIComponent(localPath(returnTo))}`);
  }

  link(provider: string): void {
    this.leave(`/api/auth/link/${encodeURIComponent(provider)}`);
  }

  async signOut(): Promise<void> {
    await firstValueFrom(this.api.logout());
    this.forget();
  }

  forget(): void {
    this.cache.clear();
    this.state.set(null);
    this.csrf.set('');
  }
}

/** Only a path on this site. Anything else becomes the home page. */
export function localPath(path: string | null | undefined): string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return '/';
  return path;
}
