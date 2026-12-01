import { createHmac } from 'node:crypto';
import { makeTicket } from './ticket';

const KEY = 'r'.repeat(64);

describe('the ticket of a run', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const ticket = makeTicket(KEY, 'run-1', 'https://api.example.org/v1', now);
  const [body, mark] = ticket.split('.') as [string, string];

  it('names the run, the address and its end, and nothing else', () => {
    expect(JSON.parse(Buffer.from(body, 'base64url').toString())).toEqual({
      runId: 'run-1',
      base: 'https://api.example.org/v1',
      exp: now.getTime() / 1000 + 1800,
    });
    expect(ticket).not.toContain(KEY);
  });

  it('is signed as contracts/copilot-events.md says', () => {
    expect(mark).toBe(createHmac('sha256', KEY).update(body).digest('base64url'));
    expect(ticket).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
  });

  // registry-copilot/tests/test_relay.py reads these same bytes.
  it('has the bytes that model-relay reads', () => {
    expect(body).toBe(
      'eyJydW5JZCI6InJ1bi0xIiwiYmFzZSI6Imh0dHBzOi8vYXBpLmV4YW1wbGUub3JnL3YxIiwi' +
        'ZXhwIjoxNzk2MTI4MjAwfQ',
    );
    expect(mark).toBe('D2y7rjhWDPlWHFDTW3LiRX3sVwkMhJ4jX4jbKNuSTGU');
  });
});
