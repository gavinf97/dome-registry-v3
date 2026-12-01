import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthStore } from '../auth/auth.store';
import { csrfInterceptor } from './csrf.interceptor';
import { EntriesApi } from './entries.api';
import { PublicCache } from './public-cache';

describe('PublicCache', () => {
  let http: HttpTestingController;
  let cache: PublicCache;
  let now = 0;

  beforeEach(() => {
    now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([csrfInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    cache = TestBed.inject(PublicCache);
  });
  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  function read(url = '/api/stats') {
    const seen: unknown[] = [];
    let error: unknown;
    cache.get(url).subscribe({ next: (v) => seen.push(v), error: (e) => (error = e) });
    return { seen, error: () => error };
  }
  async function signIn(id: string | null) {
    const done = TestBed.inject(AuthStore).refresh();
    http.expectOne('/api/auth/me').flush({ account: id && { id, curatorOf: [] }, csrfToken: 't' });
    await done;
  }

  it('asks once and then answers at once', () => {
    read();
    http.expectOne('/api/stats').flush({ n: 1 });
    expect(read().seen).toEqual([{ n: 1 }]);
  });

  it('joins a request that is running', () => {
    const a = read();
    const b = read();
    http.expectOne('/api/stats').flush({ n: 1 });
    expect([a.seen, b.seen]).toEqual([[{ n: 1 }], [{ n: 1 }]]);
  });

  it('shows an old answer while it asks again, and the new one only when it differs', () => {
    read();
    http.expectOne('/api/stats').flush({ n: 1 });
    now += 60_000;
    const same = read();
    http.expectOne('/api/stats').flush({ n: 1 });
    expect(same.seen).toEqual([{ n: 1 }]);
    now += 60_000;
    const other = read();
    http.expectOne('/api/stats').flush({ n: 2 });
    expect(other.seen).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it('passes on that something is gone, and keeps the old answer when the line breaks', () => {
    const url = '/api/entries/a';
    read(url);
    http.expectOne(url).flush({ n: 1 });
    now += 60_000;
    const broken = read(url);
    http.expectOne(url).flush(null, { status: 502, statusText: 'Bad gateway' });
    expect([broken.seen, broken.error()]).toEqual([[{ n: 1 }], undefined]);
    const gone = read(url);
    http.expectOne(url).flush({ message: 'Hidden' }, { status: 410, statusText: 'Gone' });
    expect(gone.error()).toMatchObject({ status: 410 });
    read(url);
    http.expectOne(url).flush({ n: 2 });
  });

  it('does not keep an error', () => {
    expect(read().seen).toEqual([]);
    http.expectOne('/api/stats').flush(null, { status: 500, statusText: 'Fault' });
    read();
    http.expectOne('/api/stats').flush({ n: 1 });
  });

  it('is emptied by any change, and forgets a read that began before it', () => {
    read();
    http.expectOne('/api/stats').flush({ n: 1 });
    const api = TestBed.inject(EntriesApi);
    read('/api/entries/slow');
    const slow = http.expectOne('/api/entries/slow');
    api.submit('a', 1, '').subscribe();
    http.expectOne('/api/entries/a/submit').flush({});
    slow.flush({ old: true });
    read();
    http.expectOne('/api/stats').flush({ n: 2 });
    read('/api/entries/slow');
    http.expectOne('/api/entries/slow').flush({ old: false });
  });

  it('is emptied when somebody signs in or out', async () => {
    await signIn(null);
    read();
    http.expectOne('/api/stats').flush({ n: 1 });
    await signIn('a');
    read();
    http.expectOne('/api/stats').flush({ n: 2 });
    TestBed.inject(AuthStore).forget();
    read();
    http.expectOne('/api/stats').flush({ n: 3 });
  });

  it('never holds an entry as a signed-in person sees it, nor before that is known', async () => {
    const api = TestBed.inject(EntriesApi);
    const twice = (url: string) => {
      for (const n of [1, 2]) {
        api.get('a').subscribe();
        http.expectOne(url).flush({ n });
      }
    };
    twice('/api/entries/a');
    await signIn('a');
    twice('/api/entries/a');
    api.prefetch('b');
    http.expectNone('/api/entries/b');
    await signIn(null);
    api.get('a').subscribe();
    http.expectOne('/api/entries/a').flush({ n: 1 });
    api.get('a').subscribe();
    http.expectNone('/api/entries/a');
  });
});
