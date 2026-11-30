import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthStore } from './auth.store';

const KEY = 'registry-name-asked';

/**
 * Names are hidden until a person says otherwise, so the site asks once. The answer is kept with
 * the account. The fact that we asked is kept in this browser, because the API has no place for it.
 */
@Injectable({ providedIn: 'root' })
export class NameAsked {
  private readonly auth = inject(AuthStore);
  private readonly asked = signal(read());

  readonly pending = computed(() => {
    const account = this.auth.account();
    return !!account && !account.showName && !this.asked().includes(account.id);
  });

  done(): void {
    const id = this.auth.account()?.id;
    if (!id || this.asked().includes(id)) return;
    this.asked.set([...this.asked(), id].slice(-20));
    try {
      localStorage.setItem(KEY, JSON.stringify(this.asked()));
    } catch {
      // Without storage the question comes back next time, which does no harm.
    }
  }
}

function read(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
