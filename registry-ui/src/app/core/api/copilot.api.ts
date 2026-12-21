import { HttpClient } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { AuthStore } from '../auth/auth.store';
import { readLines } from './ndjson';
import { toParams } from './query';
import { BuiltinId, CopilotEvent, CopilotMode, CopilotOptions, KeptRun, Task } from './types';

export interface RunRequest {
  entryId: string;
  task: Task;
  choice: BuiltinId | 'own';
  /** The address of the API and the name of the model, both needed with `own`. */
  baseUrl?: string;
  model?: string;
  /** How to draft with a model of the reader's own: `small` drafts one area at a time. */
  mode?: 'large' | 'small';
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

  /** The ways Copilot drafts, with the version of the prompts of each. Needs no sign-in. */
  modes() {
    return this.http.get<{ modes: CopilotMode[] }>('/api/copilot/modes');
  }

  /** The newest run on an entry, with the answers kept from it. */
  latest(entryId: string) {
    return this.http.get<{ run: KeptRun | null }>('/api/copilot/runs/latest', {
      params: toParams({ entryId }),
    });
  }

  /** The models at the reader's own address. The key is sent once as a header and not kept. */
  models(baseUrl: string, key: string) {
    return this.http.post<{ models: string[] }>(
      '/api/copilot/models',
      { baseUrl },
      { headers: { 'X-Model-Key': key } },
    );
  }

  /** Stops the person's run. Answers that arrived stay. */
  cancel() {
    return this.http.post<void>('/api/copilot/runs/cancel', {});
  }

  /** Sends the request at once, so that the key is needed for this call only. */
  run(request: RunRequest, signal: AbortSignal): AsyncGenerator<CopilotEvent> {
    const response = this.send(request, signal);
    // The reader may come later, on the next page. It still gets the error.
    response.catch(() => undefined);
    return events(response);
  }

  private send(request: RunRequest, signal: AbortSignal): Promise<Response> {
    const form = new FormData();
    form.set('entryId', request.entryId);
    form.set('task', request.task);
    form.set('choice', request.choice);
    form.set('consentVersion', request.consentVersion);
    if (request.baseUrl) form.set('baseUrl', request.baseUrl);
    if (request.model) form.set('model', request.model);
    if (request.mode) form.set('mode', request.mode);
    if (request.useOpenFullText) form.set('useOpenFullText', 'true');
    for (const pdf of request.pdfs) form.append('pdf', pdf, pdf.name);

    const headers = new Headers({ 'X-CSRF-Token': this.auth.csrfToken() });
    if (request.key) headers.set('X-Model-Key', request.key);

    return this.fetch('/api/copilot/runs', {
      method: 'POST',
      body: form,
      headers,
      credentials: 'same-origin',
      signal,
    });
  }
}

async function* events(sent: Promise<Response>): AsyncGenerator<CopilotEvent> {
  const response = await sent;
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
