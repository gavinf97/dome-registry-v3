import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError, concat, defer, filter, finalize, of, shareReplay, tap, throwError } from 'rxjs';
import { QueryValue, toParams } from './query';

/** Within this time an answer is used as it is. After it, the answer is shown while a new one loads. */
const FRESH_MS = 30_000;
const MOST = 80;

interface Kept {
  at: number;
  value: unknown;
}

/**
 * Public answers, kept in memory for as long as the page is open, so that going back is immediate.
 * Only answers that are the same for every reader belong here. It is emptied by any change a person
 * makes, and when somebody signs in or out.
 */
@Injectable({ providedIn: 'root' })
export class PublicCache {
  private readonly http = inject(HttpClient);
  private readonly kept = new Map<string, Kept>();
  private readonly running = new Map<string, Observable<unknown>>();
  private generation = 0;

  get<T>(url: string, query: Record<string, QueryValue> = {}): Observable<T> {
    return defer(() => {
      const params = toParams(query);
      const key = params.keys().length ? `${url}?${params}` : url;
      const held = this.kept.get(key);
      if (!held) return this.load<T>(key);
      const value = held.value as T;
      if (Date.now() - held.at < FRESH_MS) return of(value);
      const before = JSON.stringify(value);
      return concat(
        of(value),
        this.load<T>(key).pipe(
          filter((now) => JSON.stringify(now) !== before),
          // The server answered that it is gone, so it must go here too. A broken line changes nothing.
          catchError((e: unknown) => (isAnswer(e) ? throwError(() => e) : EMPTY)),
        ),
      );
    });
  }

  /** Loads an answer that a person will probably ask for next. */
  prefetch(url: string): void {
    if (this.kept.has(url) || this.running.has(url)) return;
    this.load(url).subscribe({ error: () => undefined });
  }

  clear(): void {
    this.generation++;
    this.kept.clear();
    this.running.clear();
  }

  private load<T>(key: string): Observable<T> {
    const running = this.running.get(key);
    if (running) return running as Observable<T>;
    const generation = this.generation;
    const request: Observable<T> = this.http.get<T>(key).pipe(
      tap({
        next: (value) => {
          if (generation === this.generation) this.keep(key, value);
        },
        error: (e: unknown) => {
          if (generation === this.generation && isAnswer(e)) this.kept.delete(key);
        },
      }),
      finalize(() => {
        if (this.running.get(key) === request) this.running.delete(key);
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.running.set(key, request);
    return request;
  }

  private keep(key: string, value: unknown): void {
    this.kept.delete(key);
    this.kept.set(key, { at: Date.now(), value });
    const oldest = this.kept.keys().next().value;
    if (this.kept.size > MOST && oldest !== undefined) this.kept.delete(oldest);
  }
}

const isAnswer = (e: unknown): boolean => e instanceof HttpErrorResponse && e.status >= 400 && e.status < 500 && e.status !== 429;
