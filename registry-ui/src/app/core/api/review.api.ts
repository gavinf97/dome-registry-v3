import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { QueryValue, toParams } from './query';
import { AnswerPatch, DetailPatch, FlagKind, Message, Publication, QueuePage, Reviewing } from './types';

@Injectable({ providedIn: 'root' })
export class ReviewApi {
  private readonly http = inject(HttpClient);

  queue(query: Record<string, QueryValue>) {
    return this.http.get<QueuePage>('/api/queue', { params: toParams(query) });
  }
  get(id: string) {
    return this.http.get<Reviewing>(`/api/reviewing/${id}`);
  }
  approve(id: string, rev: number, note?: string) {
    return this.http.post<Reviewing>(`/api/reviewing/${id}/approve`, { rev, ...(note ? { note } : {}) });
  }
  returnToDraft(id: string, rev: number, message: string) {
    return this.http.post<Reviewing>(`/api/reviewing/${id}/return`, { rev, message });
  }
  reject(id: string, rev: number, message: string) {
    return this.http.post<Reviewing>(`/api/reviewing/${id}/reject`, { rev, message });
  }
  correct(
    id: string,
    body: {
      rev: number;
      publication?: Partial<Publication>;
      answers?: AnswerPatch[];
      details?: DetailPatch[];
      reason: string;
    },
  ) {
    return this.http.patch<Reviewing>(`/api/reviewing/${id}/correct`, body);
  }
  flag(id: string, kind: FlagKind, reason: string) {
    return this.http.post<Reviewing>(`/api/reviewing/${id}/flag`, { kind, reason });
  }
  unflag(id: string, reason: string) {
    return this.http.post<Reviewing>(`/api/reviewing/${id}/unflag`, { reason });
  }
  remove(id: string, reason: string) {
    return this.http.post<Reviewing>(`/api/reviewing/${id}/remove`, { reason });
  }
  restore(id: string, reason: string) {
    return this.http.post<Reviewing>(`/api/reviewing/${id}/restore`, { reason });
  }
  version(id: string, n: number, action: 'hide' | 'unhide' | 'restore', reason: string) {
    return this.http.post<Reviewing>(`/api/reviewing/${id}/versions/${n}/${action}`, { reason });
  }
  note(id: string, audience: 'reviewers' | 'owner', text: string) {
    return this.http.post<Message>(`/api/reviewing/${id}/notes`, { audience, text });
  }
}
