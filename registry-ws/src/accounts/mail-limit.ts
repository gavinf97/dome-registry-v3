import { sha256 } from '../common/signing';

const DAY = 86_400_000;
const PER_ACCOUNT = 10;
const PER_ADDRESS = 5;
const GAP_MS = 60_000;

/** Stops the confirmation email being used to send mail to other people. Kept in memory. */
export class ConfirmationLimit {
  private readonly sent = new Map<string, number[]>();

  allow(accountId: string, email: string, now = Date.now()): boolean {
    for (const [key, times] of this.sent) {
      const recent = times.filter((t) => now - t < DAY);
      if (recent.length) this.sent.set(key, recent);
      else this.sent.delete(key);
    }
    const account = this.sent.get(`a:${accountId}`) ?? [];
    const key = `e:${sha256(email.toLowerCase())}`;
    const address = this.sent.get(key) ?? [];
    const last = Math.max(0, ...account, ...address);
    if (account.length >= PER_ACCOUNT || address.length >= PER_ADDRESS || now - last < GAP_MS)
      return false;
    this.sent.set(`a:${accountId}`, [...account, now]);
    this.sent.set(key, [...address, now]);
    return true;
  }
}
