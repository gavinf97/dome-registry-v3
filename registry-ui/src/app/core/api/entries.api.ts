import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { toParams } from './query';
import {
  Comparison,
  DetailsSchema,
  EntryDetail,
  EntryPage,
  Journal,
  MyEntry,
  Page,
  Publication,
  PublicStatus,
  Resolved,
  Stats,
  Trail,
  WorkingCopy,
  WorkingPatch,
} from './types';

export interface EntryQuery {
  q?: string;
  journal?: string;
  yearFrom?: number | null;
  yearTo?: number | null;
  authorship?: string;
  sort?: string;
  skip?: number;
  limit?: number;
}

@Injectable({ providedIn: 'root' })
export class EntriesApi {
  private readonly http = inject(HttpClient);

  list(query: EntryQuery) {
    return this.http.get<EntryPage>('/api/entries', { params: toParams({ ...query }) });
  }
  get(id: string) {
    return this.http.get<EntryDetail>(`/api/entries/${id}`);
  }
  version(id: string, n: number | string) {
    return this.http.get<EntryDetail>(`/api/entries/${id}/versions/${n}`);
  }
  compare(id: string, from: number, to: number) {
    return this.http.get<Comparison>(`/api/entries/${id}/compare`, { params: toParams({ from, to }) });
  }
  trail(id: string) {
    return this.http.get<Trail>(`/api/entries/${id}/trail`);
  }
  /** The definition of the optional details. */
  detailsSchema() {
    return this.http.get<DetailsSchema>('/api/details/schema');
  }

  stats() {
    return this.http.get<Stats>('/api/stats');
  }
  journals(q = '', limit = 25) {
    return this.http.get<Journal[]>('/api/journals', { params: toParams({ q, limit }) });
  }
  journal(id: string) {
    return this.http.get<Journal>(`/api/journals/${id}`);
  }

  resolve(identifier: string) {
    return this.http.post<Resolved>('/api/resolve', { identifier });
  }
  create(body: { identifier?: string; publication?: Partial<Publication> }) {
    return this.http.post<WorkingCopy>('/api/entries', body);
  }
  mine(query: { state?: PublicStatus | ''; skip?: number; limit?: number }) {
    return this.http.get<Page<MyEntry>>('/api/my/entries', { params: toParams(query) });
  }
  working(id: string) {
    return this.http.get<WorkingCopy>(`/api/entries/${id}/working`);
  }
  save(id: string, patch: WorkingPatch) {
    return this.http.patch<WorkingCopy>(`/api/entries/${id}/working`, patch);
  }
  submit(id: string, rev: number, changeNote: string) {
    return this.http.post<WorkingCopy>(`/api/entries/${id}/submit`, { rev, changeNote });
  }
  unsubmit(id: string, rev: number) {
    return this.http.post<WorkingCopy>(`/api/entries/${id}/unsubmit`, { rev });
  }
  discard(id: string, rev: number) {
    return this.http.delete<void>(`/api/entries/${id}/working`, { body: { rev } });
  }
  requestWithdrawal(id: string, reason: string) {
    return this.http.post<EntryDetail>(`/api/entries/${id}/withdrawal-request`, { reason });
  }
  requestJournal(body: { name: string; issn?: string; url?: string; entryId?: string }) {
    return this.http.post<{ id: string; state: 'open' }>('/api/journal-requests', body);
  }
}
