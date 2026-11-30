import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CopilotApi } from '../api/copilot.api';
import { KeptRun } from '../api/types';

export const REFRESH_MS = 5000;

/**
 * Follows the newest Copilot run on one entry. While it runs it asks again every few seconds, and
 * only when the tab is visible. Provided by each page, so it ends with the page.
 */
@Injectable()
export class RunWatch {
  private readonly api = inject(CopilotApi);
  private readonly document = inject(DOCUMENT);
  private readonly latest = signal<KeptRun | null>(null);
  readonly run = this.latest.asReadonly();

  private entryId = '';
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const onVisible = (): void => {
      if (this.document.visibilityState === 'visible') this.schedule(0);
    };
    this.document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisible);
      this.stop();
      this.entryId = '';
    });
  }

  /** Loads the newest run. A page works without it, so a fault reads as "no run". */
  async start(entryId: string): Promise<KeptRun | null> {
    this.stop();
    if (entryId !== this.entryId) this.latest.set(null);
    this.entryId = entryId;
    await this.refresh();
    return this.latest();
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  async refresh(): Promise<void> {
    const asked = this.entryId;
    if (!asked) return;
    try {
      const { run } = await firstValueFrom(this.api.latest(asked));
      if (asked === this.entryId) this.latest.set(run);
    } catch {
      // Kept as it was. A run in progress is asked about again.
    }
    if (asked === this.entryId) this.schedule(REFRESH_MS);
  }

  private schedule(delay: number): void {
    this.stop();
    if (this.latest()?.state !== 'running' || this.document.visibilityState !== 'visible') return;
    this.timer = setTimeout(() => void this.refresh(), delay);
  }
}
