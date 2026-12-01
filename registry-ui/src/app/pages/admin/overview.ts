import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, linkedSignal } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { AdminOverview } from '../../core/api/types';
import { plural } from '../../core/dome/labels';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';
import { StatTile } from '../../shared/stat-tile';
import { ActivityList } from './activity-list';
import { AdminDesk } from './desk';

/** An entry that waits longer than this is listed as needing attention. */
const LONG_DAYS = 7;

interface Tile {
  icon: string;
  value: string | null;
  label: string;
  link: string;
  query?: Params;
}

interface Attention {
  icon: string;
  text: string;
  link: string;
  query?: Params;
  fragment?: string;
  action: string;
}

const MAIL_MODES: Record<string, { word: string; text: string }> = {
  off: { word: 'Off', text: 'No email is sent' },
  allowlist: { word: 'Listed addresses only', text: 'Only the addresses listed in the server settings get mail' },
  live: { word: 'On', text: 'Everyone who asked for alerts gets mail' },
};

@Component({
  selector: 'app-overview',
  imports: [ActivityList, CurrencyPipe, DatePipe, DecimalPipe, LoadError, Loading, PageBand, RouterLink, StatTile],
  templateUrl: './overview.html',
  styleUrl: './overview.scss',
})
export class Overview {
  protected readonly desk = inject(AdminDesk);
  protected readonly plural = plural;
  /** Kept while it loads again. */
  protected readonly data = linkedSignal<AdminOverview | undefined, AdminOverview | undefined>({
    source: () => (this.desk.overview.hasValue() ? this.desk.overview.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });

  constructor() {
    if (this.desk.overview.hasValue()) this.desk.overview.reload();
  }

  protected readonly waiting = computed<Tile[]>(() => {
    const o = this.data();
    const days = o?.oldestWaitingDays;
    const oldest = days === null || days === undefined ? '' : days < 1 ? ', the oldest since today' : `, the oldest for ${plural(days, 'day')}`;
    return [
      { icon: 'clock', value: figure(o?.entries.submitted), label: `awaiting review${oldest}`, link: '/admin/entries', query: { state: 'submitted', sort: 'waiting' } },
      { icon: 'exclamation-triangle', value: figure(o?.removalRequests), label: word(o?.removalRequests, 'removal request'), link: '/admin/entries', query: { state: 'removal_requested', sort: 'waiting' } },
      { icon: 'bell', value: figure(o?.openJournalRequests), label: word(o?.openJournalRequests, 'open journal request'), link: '/admin/requests' },
    ];
  });

  protected readonly entries = computed<Tile[]>(() => {
    const e = this.data()?.entries;
    const link = '/admin/entries';
    return [
      { icon: 'check-circle', value: figure(e?.published), label: 'released', link, query: { state: 'published' } },
      { icon: 'pencil-alt', value: figure(e?.draft), label: word(e?.draft, 'draft'), link, query: { state: 'draft' } },
      { icon: 'times-circle', value: figure(e?.rejected), label: 'declined', link, query: { state: 'rejected' } },
      { icon: 'flag', value: figure(e?.flagged), label: 'with a notice', link, query: { flagged: 'true' } },
      { icon: 'trash', value: figure(e?.removed), label: 'removed', link, query: { state: 'removed' } },
    ];
  });

  protected readonly people = computed<Tile[]>(() => {
    const o = this.data();
    const link = '/admin/accounts';
    return [
      { icon: 'users', value: figure(o?.accounts), label: `${word(o?.accounts, 'account')}${o ? `, ${o.newAccounts30d} new in 30 days` : ''}`, link, query: { sort: 'newest' } },
      { icon: 'file-signature', value: figure(o?.curators), label: word(o?.curators, 'curator'), link, query: { role: 'curator' } },
      { icon: 'shield-alt', value: figure(o?.admins), label: word(o?.admins, 'DOME admin'), link, query: { role: 'admin' } },
      { icon: 'lock', value: figure(o?.suspended), label: 'suspended', link, query: { suspended: 'true' } },
    ];
  });

  protected readonly attention = computed<Attention[]>(() => {
    const o = this.data();
    if (!o) return [];
    const list: Attention[] = [];
    if (o.removalRequests)
      list.push({ icon: 'exclamation-triangle', text: `${plural(o.removalRequests, 'author asks', 'authors ask')} for a notice or a removal`, link: '/admin/entries', query: { state: 'removal_requested', sort: 'waiting' }, action: 'See the requests' });
    if (o.openJournalRequests)
      list.push({ icon: 'book', text: `${plural(o.openJournalRequests, 'journal request is', 'journal requests are')} open`, link: '/admin/requests', action: 'Answer requests' });
    if (o.oldestWaitingDays !== null && o.oldestWaitingDays >= LONG_DAYS)
      list.push({ icon: 'clock', text: `An entry has waited ${plural(o.oldestWaitingDays, 'day')} for review`, link: '/admin/entries', query: { state: 'submitted', sort: 'waiting' }, action: 'See what waits' });
    if (o.mail.failed)
      list.push({ icon: 'envelope', text: `${plural(o.mail.failed, 'email')} failed, counted since the start`, link: '/admin/overview', fragment: 'mail', action: 'See mail' });
    if (o.mail.blocked)
      list.push({ icon: 'envelope', text: `${plural(o.mail.blocked, 'email was', 'emails were')} held back, counted since the start`, link: '/admin/overview', fragment: 'mail', action: 'See mail' });
    if (o.copilot.failed30d)
      list.push({ icon: 'cogs', text: `${o.copilot.failed30d} of ${plural(o.copilot.runs30d, 'Copilot run')} failed in the last 30 days`, link: '/admin/overview', fragment: 'copilot', action: 'See Copilot' });
    if (this.spent() >= 80)
      list.push({ icon: 'chart-pie', text: `Copilot has used ${this.spent()}% of what it may spend today`, link: '/admin/overview', fragment: 'copilot', action: 'See Copilot' });
    return list;
  });

  /** The share of the daily cap, in percent. */
  protected readonly spent = computed(() => {
    const c = this.data()?.copilot;
    return c?.capUsd ? Math.min(100, Math.round((100 * c.spentTodayUsd) / c.capUsd)) : 0;
  });

  protected readonly mode = computed(() => {
    const mode = this.data()?.mail.mode ?? '';
    return MAIL_MODES[mode] ?? { word: mode, text: '' };
  });
}

/** The word that belongs to a figure shown above it. */
function word(n: number | undefined, one: string): string {
  return n === 1 ? one : `${one}s`;
}

function figure(n: number | undefined): string | null {
  return n === undefined ? null : n.toLocaleString('en-GB');
}
