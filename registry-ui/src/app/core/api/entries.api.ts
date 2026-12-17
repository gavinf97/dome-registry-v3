import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { tap } from 'rxjs';
import { AuthStore } from '../auth/auth.store';
import { PublicCache } from './public-cache';
import { toParams } from './query';
import {
  Comparison,
  DetailsSchema,
  EntryDetail,
  EntryPage,
  EntrySummary,
  Journal,
  JournalStats,
  MyEntry,
  ObservatoryPaper,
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
  private readonly cache = inject(PublicCache);
  private readonly auth = inject(AuthStore);
  /** The entries of the last list, so that a page can show a title before the entry arrives. */
  private last: readonly EntrySummary[] = [];

  list(query: EntryQuery) {
    return this.cache.get<EntryPage>('/api/entries', { ...query }).pipe(tap((page) => (this.last = page.items)));
  }
  seen(id: string): EntrySummary | undefined {
    return this.last.find((e) => e.id === id);
  }
  /** What a signed-in person may do, and their drafts, come with an entry. Those are never kept. */
  get(id: string) {
    const url = `/api/entries/${id}`;
    return this.isReader() ? this.cache.get<EntryDetail>(url) : this.http.get<EntryDetail>(url);
  }
  prefetch(id: string): void {
    if (!this.isReader()) return;
    this.cache.prefetch(`/api/entries/${id}`);
    this.cache.prefetch(`/api/entries/${id}/trail`);
  }
  private isReader(): boolean {
    return this.auth.loaded() && !this.auth.unavailable() && !this.auth.signedIn();
  }
  version(id: string, n: number | string) {
    return this.http.get<EntryDetail>(`/api/entries/${id}/versions/${n}`);
  }
  compare(id: string, from: number, to: number) {
    return this.http.get<Comparison>(`/api/entries/${id}/compare`, { params: toParams({ from, to }) });
  }
  trail(id: string) {
    return this.cache.get<Trail>(`/api/entries/${id}/trail`);
  }
  observatory(id: string) {
    return this.cache.get<{ paper: ObservatoryPaper | null }>(`/api/entries/${id}/observatory`);
  }
  /** The definition of the optional details. */
  detailsSchema() {
    return this.http.get<DetailsSchema>('/api/details/schema');
  }

  stats() {
    return this.cache.get<Stats>('/api/stats');
  }
  journals(q = '', limit = 25, skip = 0) {
    return this.cache.get<Journal[]>('/api/journals', { q, limit, ...(skip ? { skip } : {}) });
  }
  journalStats(id: string) {
    return this.cache.get<JournalStats>(`/api/journals/${id}/stats`);
  }
  journal(id: string) {
    return this.cache.get<Journal>(`/api/journals/${id}`);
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
  submit(id: string, rev: number, changeNote: string, submitterIsAuthor = false) {
    return this.http.post<WorkingCopy>(`/api/entries/${id}/submit`, {
      rev,
      changeNote,
      ...(submitterIsAuthor ? { submitterIsAuthor } : {}),
    });
  }
  unsubmit(id: string, rev: number) {
    return this.http.post<WorkingCopy>(`/api/entries/${id}/unsubmit`, { rev });
  }
  discard(id: string, rev: number) {
    return this.http.delete<void>(`/api/entries/${id}/working`, { body: { rev } });
  }
  requestRemoval(id: string, reason: string) {
    return this.http.post<EntryDetail>(`/api/entries/${id}/removal-request`, { reason });
  }
  requestJournal(body: { name: string; issn?: string; url?: string; entryId?: string }) {
    return this.http.post<{ id: string; state: 'open' }>('/api/journal-requests', body);
  }
}
