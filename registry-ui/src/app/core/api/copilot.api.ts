import { HttpClient } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { AuthStore } from '../auth/auth.store';
import { readLines } from './ndjson';
import { toParams } from './query';
import { CopilotEvent, CopilotOptions, KeptRun, Task } from './types';

export interface RunRequest {
  entryId: string;
  task: Task;
  choice: string;
  model?: string;
  consentVersion: string;
  pdfs: readonly File[];
  useOpenFullText: boolean;
  /** The reader's own key. Sent once as a header and not kept. */
  key?: string;
}

/** Streams need fetch, because HttpClient does not hand over a body in parts. */
export const STREAM_FETCH = new InjectionToken<typeof fetch>('STREAM_FETCH', {
  providedIn: 'root',
  factory: () => (input, init) => fetch(input, init),
});

export class CopilotRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

@Injectable({ providedIn: 'root' })
export class CopilotApi {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthStore);
  private readonly fetch = inject(STREAM_FETCH);

  options() {
    return this.http.get<CopilotOptions>('/api/copilot/options');
  }

  /** The newest run on an entry, with the answers kept from it. */
  latest(entryId: string) {
    return this.http.get<{ run: KeptRun | null }>('/api/copilot/runs/latest', {
      params: toParams({ entryId }),
    });
  }

  /** Stops the person's run. Answers that arrived stay. */
  cancel() {
    return this.http.post<void>('/api/copilot/runs/cancel', {});
  }

  async *run(request: RunRequest, signal: AbortSignal): AsyncGenerator<CopilotEvent> {
    const form = new FormData();
    form.set('entryId', request.entryId);
    form.set('task', request.task);
    form.set('choice', request.choice);
    form.set('consentVersion', request.consentVersion);
    if (request.model) form.set('model', request.model);
    if (request.useOpenFullText) form.set('useOpenFullText', 'true');
    for (const pdf of request.pdfs) form.append('pdf', pdf, pdf.name);

    const headers = new Headers({ 'X-CSRF-Token': this.auth.csrfToken() });
    if (request.key) headers.set('X-Model-Key', request.key);

    const response = await this.fetch('/api/copilot/runs', {
      method: 'POST',
      body: form,
      headers,
      credentials: 'same-origin',
      signal,
    });
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => null);
      const message =
        typeof body?.message === 'string'
          ? body.message
          : 'DOME Copilot could not start and your draft is unchanged, please try again in a few minutes.';
      throw new CopilotRequestError(message, response.status);
    }
    yield* readLines<CopilotEvent>(response.body);
  }
}
