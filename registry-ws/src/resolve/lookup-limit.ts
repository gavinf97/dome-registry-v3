import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

const WINDOW_MS = 60_000;
const PER_WINDOW = 30;
const MAX_ACCOUNTS = 10_000;

/** Each lookup reaches other people's services, so one account gets a fixed number a minute. */
@Injectable()
export class LookupLimit {
  private readonly windows = new Map<string, { until: number; count: number }>();

  take(accountId: string, now = Date.now()): void {
    const window = this.windows.get(accountId);
    if (!window || window.until <= now) {
      if (this.windows.size >= MAX_ACCOUNTS) this.clear(now);
      this.windows.set(accountId, { until: now + WINDOW_MS, count: 1 });
      return;
    }
    if (++window.count > PER_WINDOW)
      throw new HttpException(
        'That is many lookups in one minute. Please wait a minute and try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }

  private clear(now: number): void {
    for (const [id, window] of this.windows) if (window.until <= now) this.windows.delete(id);
    if (this.windows.size >= MAX_ACCOUNTS) this.windows.clear();
  }
}
