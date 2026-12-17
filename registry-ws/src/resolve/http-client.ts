import { Injectable } from '@nestjs/common';

export const USER_AGENT = 'dome-registry/3 (research software)';

/** The only hosts this service looks papers up on. The caller names one and never a URL. */
const HOSTS = {
  europePmc: { origin: 'https://www.ebi.ac.uk', path: '/europepmc/webservices/rest/' },
  crossref: { origin: 'https://api.crossref.org', path: '/works/' },
  observatory: { origin: 'https://observatory.dome-ml.org', path: '/api/records' },
} as const;
export type UpstreamHost = keyof typeof HOSTS;

export interface GetOptions {
  /** Path segments after the base path. Each one is encoded. */
  segments: string[];
  query?: Record<string, string>;
  accept: 'application/json' | 'application/xml';
  maxBytes: number;
  timeoutMs: number;
}

/** The source could not answer. It says nothing about whether the paper exists. */
export class UpstreamUnavailable extends Error {
  constructor() {
    super('The lookup service did not answer');
  }
}

const RETRY_AFTER_MS = 400;
const MAX_CONCURRENT = 4;
const MAX_WAITING = 50;

/** GET requests to the fixed hosts, with a timeout, a size cap and one retry after a quick fault. */
@Injectable()
export class HttpClient {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  /** The body, or null when the source says there is no such thing. */
  async get(host: UpstreamHost, options: GetOptions): Promise<string | null> {
    const url = this.url(host, options);
    await this.acquire();
    try {
      const started = Date.now();
      try {
        return await this.once(url, options);
      } catch (err) {
        // After a timeout the person has waited long enough. Go on to the next source.
        if (Date.now() - started >= options.timeoutMs * 0.9) throw err;
        await new Promise((done) => setTimeout(done, RETRY_AFTER_MS));
        return await this.once(url, options);
      }
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }

  private url(host: UpstreamHost, { segments, query }: GetOptions): URL {
    const { origin, path } = HOSTS[host];
    // "." and ".." survive encoding and would climb out of the base path.
    if (segments.some((s) => !s || /^\.{1,2}$/.test(s))) throw new UpstreamUnavailable();
    const url = new URL(path + segments.map(encodeURIComponent).join('/'), origin);
    for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value);
    if (url.origin !== origin || !url.pathname.startsWith(path)) throw new UpstreamUnavailable();
    return url;
  }

  private async once(url: URL, options: GetOptions): Promise<string | null> {
    const signal = AbortSignal.timeout(options.timeoutMs);
    try {
      let response = await this.fetch(url, options.accept, signal);
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const next = new URL(response.headers.get('location') ?? '', url);
        if (next.origin !== url.origin) throw new UpstreamUnavailable();
        response = await this.fetch(next, options.accept, signal);
      }
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      const type = response.headers.get('content-type') ?? '';
      const wanted = options.accept === 'application/json' ? /json/i : /xml/i;
      if (response.status !== 200 || !wanted.test(type)) {
        await response.body?.cancel();
        throw new UpstreamUnavailable();
      }
      return await this.read(response, options.maxBytes);
    } catch {
      // The cause can hold the address, which holds what the person typed. It is not passed on.
      throw new UpstreamUnavailable();
    }
  }

  private fetch(url: URL, accept: string, signal: AbortSignal): Promise<Response> {
    return fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: { Accept: accept, 'User-Agent': USER_AGENT },
    });
  }

  private async read(response: Response, maxBytes: number): Promise<string> {
    if (!response.body) return '';
    const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new UpstreamUnavailable();
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  private async acquire(): Promise<void> {
    if (this.running < MAX_CONCURRENT) {
      this.running++;
      return;
    }
    if (this.waiting.length >= MAX_WAITING) throw new UpstreamUnavailable();
    await new Promise<void>((go) => this.waiting.push(go));
    this.running++;
  }
}
