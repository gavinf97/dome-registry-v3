import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthStore, localPath } from '../auth/auth.store';
import { errorBody, errorMessage, errorStatus } from './api-error';
import { CopilotApi, RunRequest, STREAM_FETCH } from './copilot.api';
import { csrfInterceptor } from './csrf.interceptor';
import { readLines } from './ndjson';

const stream = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of source) out.push(item);
  return out;
}

describe('readLines', () => {
  it('joins lines split across chunks and reads a last line without a newline', async () => {
    const items = await collect(readLines(stream(['{"a":', '1}\n{"a":2}\n\n{"a"', ':3}'])));
    expect(items).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
  });

  it('keeps a letter whose bytes arrive in two chunks', async () => {
    const bytes = new TextEncoder().encode('{"a":"é"}\n');
    const split = bytes.findIndex((b) => b > 127) + 1;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, split));
        c.enqueue(bytes.slice(split));
        c.close();
      },
    });
    expect(await collect(readLines(body))).toEqual([{ a: 'é' }]);
  });
});

describe('errors', () => {
  const http = (status: number, error: unknown) => new HttpErrorResponse({ status, error });

  it('use the sentence from the API', () => {
    expect(errorMessage(http(409, { message: 'Someone else saved this entry.' }))).toBe('Someone else saved this entry.');
    expect(errorMessage(http(400, { message: ['One.', 'Two.'] }))).toContain('Two.');
  });

  it('say something useful without one, and never show a raw body', () => {
    expect(errorMessage(http(0, null))).toContain('still on this page');
    expect(errorMessage(http(502, '<html>Bad gateway</html>'))).not.toContain('html');
    expect(errorMessage(http(429, null))).toContain('in a minute');
  });

  it('are read through the wrapper a resource adds', () => {
    const wrapped = new Error('resource failed', { cause: http(410, { hiddenReason: 'Why' }) });
    expect(errorStatus(wrapped)).toBe(410);
    expect(errorBody<{ hiddenReason: string }>(wrapped).hiddenReason).toBe('Why');
  });
});

describe('localPath', () => {
  it('allows only paths on this site', () => {
    expect(localPath('/review/abc?x=1')).toBe('/review/abc?x=1');
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', '', undefined]) {
      expect(localPath(bad)).toBe('/');
    }
  });
});

describe('requests', () => {
  let http: HttpTestingController;
  const calls: { headers: Headers; body: FormData }[] = [];

  beforeEach(async () => {
    calls.length = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([csrfInterceptor])),
        provideHttpClientTesting(),
        {
          provide: STREAM_FETCH,
          useValue: async (_url: string, init: RequestInit) => {
            calls.push({ headers: init.headers as Headers, body: init.body as FormData });
            return new Response(stream(['{"type":"done","answers":0}\n']));
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const ready = TestBed.inject(AuthStore).ready();
    http.expectOne('/api/auth/me').flush({ account: null, csrfToken: 'tok' });
    await ready;
  });

  it('carry the CSRF token when they write, and only then', () => {
    const client = TestBed.inject(HttpClient);
    client.post('/api/entries', {}).subscribe();
    client.get('/api/entries').subscribe();
    expect(http.expectOne({ method: 'POST', url: '/api/entries' }).request.headers.get('X-CSRF-Token')).toBe('tok');
    expect(http.expectOne({ method: 'GET', url: '/api/entries' }).request.headers.has('X-CSRF-Token')).toBe(false);
  });

  it('send a model key as a header for one run and keep it out of the body', async () => {
    const run: RunRequest = { entryId: 'e1', task: 'details', choice: 'own', baseUrl: 'https://api.example.org/v1', model: 'org/some-model', mode: 'small', consentVersion: '1', pdfs: [], useOpenFullText: true, key: 'k' };
    await collect(TestBed.inject(CopilotApi).run(run, new AbortController().signal));
    expect(calls[0].headers.get('X-Model-Key')).toBe('k');
    expect(calls[0].headers.get('X-CSRF-Token')).toBe('tok');
    expect(calls[0].body.get('task')).toBe('details');
    expect(calls[0].body.get('baseUrl')).toBe('https://api.example.org/v1');
    expect(calls[0].body.get('model')).toBe('org/some-model');
    expect(calls[0].body.get('mode')).toBe('small');
    expect(calls[0].body.has('pipeline')).toBe(false);
    expect([...calls[0].body.entries()].some(([, value]) => value === 'k')).toBe(false);
    await collect(TestBed.inject(CopilotApi).run({ ...run, key: undefined }, new AbortController().signal));
    expect(calls[1].headers.has('X-Model-Key')).toBe(false);
  });

  it('send a run at once, also when it is read later', () => {
    const run: RunRequest = { entryId: 'e1', task: 'answers', choice: 'deepseek', consentVersion: '1', pdfs: [], useOpenFullText: true };
    TestBed.inject(CopilotApi).run(run, new AbortController().signal);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.has('mode')).toBe(false);
  });
});
