import { MailTemplate } from '../seams';
import { cleanText, escapeHtml } from './text';

/** The only data a template can show. Anything else a caller passes is dropped before storage. */
export interface AlertData {
  /** The entry's short id. */
  entry: string;
  title: string;
  journal: string;
  days: string;
  audience: 'owner' | 'reviewer';
}

export interface Email {
  subject: string;
  text: string;
  html: string;
}

interface Copy {
  subject: string;
  /** What to do. Always the first line. */
  action: string;
  more: string[];
  linkLabel: string;
  path: string;
}

const id = (data: AlertData): string => encodeURIComponent(data.entry);
const named = (subject: string, data: AlertData): string =>
  data.title ? `${subject}: ${data.title}` : subject;
const facts = (data: AlertData): string[] => [
  ...(data.title ? [`Entry: ${data.title}`] : []),
  ...(data.journal ? [`Journal: ${data.journal}`] : []),
];
const ownerPath = (data: AlertData): string => (data.entry ? `/submit/${id(data)}` : '/my-entries');
const reviewPath = (data: AlertData): string => (data.entry ? `/reviewing/${id(data)}` : '/queue');
const publicPath = (data: AlertData): string =>
  data.entry ? `/review/${id(data)}` : '/my-entries';

const COPY: Record<Exclude<MailTemplate, 'confirm-email'>, (data: AlertData) => Copy> = {
  'submission-received': (d) => ({
    subject: named('We received your entry', d),
    action: 'You do not need to do anything now.',
    more: [
      ...facts(d),
      'A reviewer will read the entry and we will write to you with the decision.',
    ],
    linkLabel: 'Open your entry',
    path: ownerPath(d),
  }),
  'new-submission': (d) => ({
    subject: named('New entry to review', d),
    action: 'Open the entry and review it.',
    more: facts(d),
    linkLabel: 'Review the entry',
    path: reviewPath(d),
  }),
  'changes-requested': (d) => ({
    subject: named('Changes requested', d),
    action: 'Open your entry, read the message, then send it for review again.',
    more: facts(d),
    linkLabel: 'Open your entry',
    path: ownerPath(d),
  }),
  returned: (d) => ({
    subject: named('Your entry is a draft again', d),
    action: 'Open your entry and read the message from the reviewer.',
    more: [...facts(d), 'You can change the entry and send it for review again.'],
    linkLabel: 'Open your entry',
    path: ownerPath(d),
  }),
  'taken-back': (d) => ({
    subject: named('An author took an entry back', d),
    action: 'You do not need to review this entry now.',
    more: facts(d),
    linkLabel: 'Open the entry',
    path: reviewPath(d),
  }),
  approved: (d) => ({
    subject: named('Your entry is published', d),
    action: 'Read the published entry and check that it is right.',
    more: [
      ...facts(d),
      'You can edit it at any time, and each change is reviewed before it appears.',
    ],
    linkLabel: 'Read the published entry',
    path: publicPath(d),
  }),
  rejected: (d) => ({
    subject: named('Your entry was declined', d),
    action: 'Open your entry to read the reason.',
    more: [...facts(d), 'You can change the entry and send it for review again.'],
    linkLabel: 'Open your entry',
    path: ownerPath(d),
  }),
  corrected: (d) => ({
    subject: named('A reviewer corrected your entry', d),
    action: 'Open your entry and check the correction.',
    more: [...facts(d), 'The entry history shows what changed and why.'],
    linkLabel: 'Check the correction',
    path: publicPath(d),
  }),
  /** Queued by an earlier version only, like changes-requested. */
  withdrawn: (d) => ({
    subject: named('Your entry was withdrawn', d),
    action: 'Open your entry to read the reason.',
    more: facts(d),
    linkLabel: 'Open your entry',
    path: publicPath(d),
  }),
  flagged: (d) => ({
    subject: named('Your entry has a notice', d),
    action: 'Open your entry to read the notice and the reason.',
    more: [...facts(d), 'The entry and its answers stay public.'],
    linkLabel: 'Open your entry',
    path: publicPath(d),
  }),
  removed: (d) => ({
    subject: named('Your entry was removed', d),
    action: 'Open your entry to read the reason.',
    more: [...facts(d), 'The answers are no longer public, and nothing was deleted.'],
    linkLabel: 'Open your entry',
    path: publicPath(d),
  }),
  message: (d) => ({
    subject: named('New message about an entry', d),
    action: 'Open the entry and read the message.',
    more: facts(d),
    linkLabel: 'Read the message',
    path: d.audience === 'reviewer' ? reviewPath(d) : ownerPath(d),
  }),
  'grant-given': (d) => ({
    subject: d.journal
      ? `You can now review entries for ${d.journal}`
      : 'You can now review entries for a journal',
    action: 'Sign in and open the review queue.',
    more: ['You can read and review the entries of this journal.'],
    linkLabel: 'Open the review queue',
    path: '/queue',
  }),
  'grant-ended': (d) => ({
    subject: d.journal
      ? `Your review access for ${d.journal} has ended`
      : 'Your review access for a journal has ended',
    action: 'You do not need to do anything.',
    more: ['If this is a mistake, write to the DOME Registry team.'],
    linkLabel: 'Open DOME Registry',
    path: '/',
  }),
  'journal-requested': (d) => ({
    subject: 'A journal was asked for',
    action: 'Open the requests and answer this one.',
    more: d.journal ? [`Journal: ${d.journal}`] : [],
    linkLabel: 'Open the requests',
    path: '/admin/requests',
  }),
  'account-created': () => ({
    subject: 'A new account was made',
    action: 'You do not need to do anything.',
    more: ['This email is sent at most once an hour.'],
    linkLabel: 'Open the accounts',
    path: '/admin/accounts',
  }),
  'waiting-reminder': (d) => ({
    subject: named('An entry is waiting for review', d),
    action: 'Open the entry and review it.',
    more: [...facts(d), ...(d.days ? [`It has waited for ${d.days} days.`] : [])],
    linkLabel: 'Review the entry',
    path: reviewPath(d),
  }),
};

const FOOTER = 'You can change which emails you receive on your account page in DOME Registry.';
const CONFIRM_FOOTER =
  'If you did not ask for this, ignore this email and the address stays unconfirmed.';

/** Picks the known fields out of whatever a caller passes, and makes each safe to show. */
export function alertData(
  data: Record<string, unknown>,
  audience: AlertData['audience'],
): AlertData {
  const entry = [data.entry, data.shortid, data.entryId, data.id].find(
    (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v),
  );
  return {
    entry: typeof entry === 'string' ? entry : '',
    title: cleanText(data.title, 120),
    journal: cleanText(data.journal ?? data.journalName, 120),
    days: typeof data.days === 'string' && /^\d{1,4}$/.test(data.days) ? data.days : '',
    audience,
  };
}

function build(
  subject: string,
  action: string,
  body: { text: string[]; html: string },
  link: { label: string; href: string },
  footer: string,
): Email {
  const text = [action, ...body.text, `${link.label}: ${link.href}`, footer].join('\n\n') + '\n';
  const html =
    '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
    `<title>${escapeHtml(subject)}</title></head><body>` +
    `<p><strong>${escapeHtml(action)}</strong></p>${body.html}` +
    `<p><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></p>` +
    `<p>${escapeHtml(footer)}</p></body></html>\n`;
  return { subject: cleanText(subject, 200), text, html };
}

const paragraphs = (lines: string[]): string =>
  lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('');

export function renderAlert(
  template: Exclude<MailTemplate, 'confirm-email'>,
  data: AlertData,
  origin: string,
): Email {
  const copy = COPY[template](data);
  return build(
    copy.subject,
    copy.action,
    { text: copy.more, html: paragraphs(copy.more) },
    { label: copy.linkLabel, href: origin + copy.path },
    FOOTER,
  );
}

export function renderConfirmation(link: string): Email {
  return build(
    'Confirm your email address for DOME Registry',
    'Open the link to confirm this address.',
    { text: [], html: '' },
    { label: 'Confirm this address', href: link },
    CONFIRM_FOOTER,
  );
}

/** The daily email. One line for each alert and one link. */
export function renderDigest(
  items: { template: Exclude<MailTemplate, 'confirm-email'>; data: AlertData }[],
  total: number,
  origin: string,
): Email {
  const lines = items.map((item) => cleanText(COPY[item.template](item.data).subject, 200));
  const rest = total > lines.length ? [`There are ${total - lines.length} more.`] : [];
  const reviewing = items.every((item) =>
    /^\/(queue|reviewing|admin)/.test(COPY[item.template](item.data).path),
  );
  const path = reviewing ? '/queue' : '/my-entries';
  return build(
    total === 1 ? 'One update in DOME Registry' : `${total} updates in DOME Registry`,
    'Sign in to read these updates.',
    {
      text: [...lines.map((line) => `* ${line}`), ...rest],
      html:
        `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` +
        paragraphs(rest),
    },
    { label: reviewing ? 'Open the review queue' : 'Open my entries', href: origin + path },
    FOOTER,
  );
}

export const isAlertTemplate = (value: string): value is Exclude<MailTemplate, 'confirm-email'> =>
  Object.hasOwn(COPY, value);
