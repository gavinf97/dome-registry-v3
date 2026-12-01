import { createHmac } from 'node:crypto';

/** A run ends after 25 minutes. */
const LIFE_SECONDS = 30 * 60;

/**
 * Names the one address that a run may call. registry-copilot passes it on to model-relay and has
 * no key to make one, so a hostile paper cannot choose where data goes.
 */
export function makeTicket(
  relayKey: string,
  runId: string,
  base: string,
  now: Date = new Date(),
): string {
  const exp = Math.floor(now.getTime() / 1000) + LIFE_SECONDS;
  const body = Buffer.from(JSON.stringify({ runId, base, exp })).toString('base64url');
  return `${body}.${createHmac('sha256', relayKey).update(body).digest('base64url')}`;
}
