import { alertData, renderAlert, renderConfirmation, renderDigest } from './templates';
import { isAlertTemplate } from './templates';
import { cleanText, escapeHtml, isSingleAddress } from './text';

const ORIGIN = 'http://localhost:8180';
const ALERTS = [
  'submission-received',
  'new-submission',
  'changes-requested',
  'returned',
  'taken-back',
  'approved',
  'rejected',
  'corrected',
  'withdrawn',
  'flagged',
  'removed',
  'message',
  'grant-given',
  'grant-ended',
  'waiting-reminder',
  'journal-requested',
  'account-created',
] as const;

const data = alertData(
  { entry: 'abc123', title: 'A test paper', journal: 'Test Journal', days: '9' },
  'reviewer',
);
const links = (text: string): string[] => text.match(/https?:\/\/[^\s"<]+/g) ?? [];

describe('email templates', () => {
  it.each(ALERTS)('%s has one link to this site and follows the style guide', (template) => {
    const email = renderAlert(template, data, ORIGIN);
    expect(links(email.text)).toHaveLength(1);
    expect(links(email.html)).toHaveLength(1);
    expect(links(email.text)[0]).toMatch(/^http:\/\/localhost:8180\//);
    expect(email.html).toContain('<html lang="en">');
    expect(email.html).not.toMatch(/<(img|script|style|iframe|form|link)|src=|url\(/i);
    const all = email.subject + email.text;
    expect(all).not.toMatch(/[\u2013\u2014!]|\p{Extended_Pictographic}/u);
    // The first line says what to do, and the same words open the HTML.
    const first = email.text.split('\n')[0]!;
    expect(first).toMatch(/^(Open|Read|Sign in|You do not need)/);
    expect(email.html).toContain(`<p><strong>${escapeHtml(first)}</strong></p>`);
  });

  it('renders the confirmation and the daily email', () => {
    const confirm = renderConfirmation(`${ORIGIN}/confirm-email?token=a&b=c`);
    expect(links(confirm.text)).toEqual([`${ORIGIN}/confirm-email?token=a&b=c`]);
    expect(confirm.html).toContain('token=a&amp;b=c');
    const digest = renderDigest([{ template: 'new-submission', data }], 3, ORIGIN);
    expect(digest.subject).toBe('3 updates in DOME Registry');
    expect(digest.text).toContain('There are 2 more.');
    expect(links(digest.text)).toEqual([`${ORIGIN}/queue`]);
    expect(links(renderAlert('new-submission', data, ORIGIN).text)).toEqual([
      `${ORIGIN}/reviewing/abc123`,
    ]);
  });

  it('escapes everything a person can write', () => {
    const nasty = alertData(
      { entry: 'x', title: '<img src=x onerror=alert(1)>"&\'', journal: '</p><script>' },
      'owner',
    );
    const digest = renderDigest([{ template: 'new-submission', data: nasty }], 1, ORIGIN);
    for (const { html } of [renderAlert('new-submission', nasty, ORIGIN), digest]) {
      expect(html).not.toMatch(/<(img|script)/);
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;&quot;&amp;&#39;');
    }
  });

  it('keeps line breaks and hidden marks out of subjects', () => {
    const nasty = alertData(
      { title: 'A\r\nBcc: other@example.org\u2028\u202eevil', journal: 'J\nX-Header: 1' },
      'owner',
    );
    for (const template of ALERTS) {
      const { subject } = renderAlert(template, nasty, ORIGIN);
      expect(subject).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
    }
  });

  it('removes links from text a person wrote', () => {
    const nasty = alertData(
      { title: 'See https://evil.example/a www.evil.example evil.example/login now' },
      'owner',
    );
    expect(nasty.title).toBe('See now');
  });

  it('drops fields it does not know and unsafe ids', () => {
    const picked = alertData(
      { entry: '../admin', title: 't', content: 'manuscript text', days: 'x' },
      'owner',
    );
    expect(picked).toEqual({ entry: '', title: 't', journal: '', days: '', audience: 'owner' });
    expect(isAlertTemplate('confirm-email')).toBe(false);
    expect(isAlertTemplate('constructor')).toBe(false);
  });

  it('cleanText ignores values that are not text and limits length', () => {
    expect(cleanText({ $ne: 1 })).toBe('');
    expect(cleanText('a'.repeat(5000), 50)).toHaveLength(50);
  });

  it.each([
    'a@example.org\r\nBcc: b@example.org',
    'a@example.org, b@example.org',
    'A <a@example.org>',
    'a@example.org;b@example.org',
    '"a b"@example.org',
    'a@',
    '',
    undefined,
    ['a@example.org'],
  ])('refuses the address %p', (value) => expect(isSingleAddress(value)).toBe(false));

  it('accepts a plain address', () => expect(isSingleAddress("o'n.b+c@example.org")).toBe(true));
});
