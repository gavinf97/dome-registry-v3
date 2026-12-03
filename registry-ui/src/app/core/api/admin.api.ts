import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { QueryValue, toParams } from './query';
import { AdminAccount, AdminAccountDetail, AdminJournal, AdminOverview, AssignResult, AuditEvent, ClaimRequest, ClaimRequestState, EntryDetail, Grant, JournalKind, JournalRequest, Page, QueuePage, Tombstone } from './types';

export type AdminEvent = AdminOverview['activity'][number];
/** The activity of one person is sent with the stream of each event, as in the overview. */
export type AccountRecord = Omit<AdminAccountDetail, 'activity'> & { activity: AdminEvent[] };

@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);

  overview() {
    return this.http.get<AdminOverview>('/api/admin/overview');
  }
  entries(query: Record<string, QueryValue>) {
    return this.http.get<QueuePage>('/api/admin/entries', { params: toParams(query) });
  }
  account(id: string) {
    return this.http.get<AccountRecord>(`/api/admin/accounts/${id}`);
  }
  accounts(query: Record<string, QueryValue>) {
    return this.http.get<Page<AdminAccount>>('/api/admin/accounts', { params: toParams(query) });
  }
  suspend(id: string, suspended: boolean, reason: string) {
    return this.http.patch<AdminAccount>(`/api/admin/accounts/${id}`, { suspended, reason });
  }

  journals(query: Record<string, QueryValue>) {
    return this.http.get<AdminJournal[]>('/api/admin/journals', { params: toParams(query) });
  }
  updateJournal(id: string, body: { active?: boolean; alertMailbox?: string | null }) {
    return this.http.patch<AdminJournal>(`/api/admin/journals/${id}`, body);
  }
  addJournal(body: { name: string; issns: string[]; kind: JournalKind }) {
    return this.http.post<AdminJournal>('/api/admin/journals', body);
  }
  grants(journalId: string) {
    return this.http.get<Grant[]>(`/api/admin/journals/${journalId}/grants`);
  }
  addGrant(journalId: string, accountId: string, endsAt?: string) {
    return this.http.post<Grant>(`/api/admin/journals/${journalId}/grants`, {
      accountId,
      ...(endsAt ? { endsAt } : {}),
    });
  }
  removeGrant(id: string, reason: string) {
    return this.http.delete<void>(`/api/admin/grants/${id}`, { body: { reason } });
  }
  journalRequests() {
    return this.http.get<JournalRequest[]>('/api/admin/journal-requests', {
      params: toParams({ state: 'open', limit: 100 }),
    });
  }
  decideJournalRequest(id: string, state: 'added' | 'declined', journalId?: string) {
    return this.http.patch<JournalRequest>(`/api/admin/journal-requests/${id}`, {
      state,
      ...(journalId ? { journalId } : {}),
    });
  }

  claimRequests(state: ClaimRequestState | 'all') {
    return this.http.get<ClaimRequest[]>('/api/admin/claim-requests', {
      params: toParams({ ...(state === 'all' ? {} : { state }), limit: 100 }),
    });
  }
  decideClaimRequest(id: string, state: 'approved' | 'declined', reason: string) {
    return this.http.patch<ClaimRequest>(`/api/admin/claim-requests/${id}`, {
      state,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    });
  }

  lock(id: string, locked: boolean, reason: string) {
    return this.http.post<EntryDetail>(`/api/admin/entries/${id}/lock`, { locked, reason });
  }
  transfer(id: string, accountId: string, reason: string) {
    return this.http.post<EntryDetail>(`/api/admin/entries/${id}/transfer`, { accountId, reason });
  }
  setJournal(id: string, journalId: string | null, reason: string) {
    return this.http.post<EntryDetail>(`/api/admin/entries/${id}/journal`, { journalId, reason });
  }
  assign(id: string, accountId: string | null) {
    return this.http.post<EntryDetail>(`/api/admin/entries/${id}/assign`, { accountId });
  }
  assignMany(ids: string[], accountId: string) {
    return this.http.post<{ results: AssignResult[] }>('/api/admin/entries/assign', { ids, accountId });
  }
  purge(id: string, confirm: string, reason: string) {
    return this.http.post<Tombstone>(`/api/admin/entries/${id}/purge`, { confirm, reason });
  }
  audit(query: Record<string, QueryValue>) {
    return this.http.get<Page<AuditEvent>>('/api/admin/audit', { params: toParams(query) });
  }
}
