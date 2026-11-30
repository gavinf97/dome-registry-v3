import { HttpErrorResponse } from '@angular/common/http';

export interface StaleInfo {
  rev: number;
  updatedAt: string;
  updatedByName: string;
}

const OFFLINE =
  'We could not reach the Registry. Check your connection and try again. Anything you typed is still on this page.';
const FALLBACK = 'Something went wrong on our side. Try again in a few minutes.';

/** The sentence to show for a failed request. The API writes it. This fills in when it cannot. */
export function errorMessage(error: unknown): string {
  const http = unwrap(error);
  if (!http) return error instanceof Error && error.message ? error.message : FALLBACK;
  if (http.status === 0) return OFFLINE;
  const message: unknown = http.error?.message;
  if (typeof message === 'string' && message.trim()) return message;
  if (Array.isArray(message) && message.length) return message.join('. ');
  if (http.status === 404) return 'We could not find that page or entry.';
  if (http.status === 401) return 'You need to sign in to do that.';
  if (http.status === 403) return 'Your account does not have access to this.';
  if (http.status === 429) return 'Too many requests in a short time. Wait a minute and try again.';
  return FALLBACK;
}

export function errorStatus(error: unknown): number | null {
  return unwrap(error)?.status ?? null;
}

export function errorBody<T = Record<string, unknown>>(error: unknown): Partial<T> {
  const body: unknown = unwrap(error)?.error;
  return body && typeof body === 'object' ? (body as Partial<T>) : {};
}

/** A resource wraps errors, so look one level down as well. */
function unwrap(error: unknown): HttpErrorResponse | null {
  if (error instanceof HttpErrorResponse) return error;
  const cause = (error as { cause?: unknown } | null)?.cause;
  return cause instanceof HttpErrorResponse ? cause : null;
}
