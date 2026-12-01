import { setTimeout as pause } from 'node:timers/promises';
import { EXIT, plain, SafeError } from './names';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
export const ZENODO = 'https://zenodo.org';
export const ZENODO_SANDBOX = 'https://sandbox.zenodo.org';

const MAX_BYTES = 20 * 1024 * 1024;
const READ_MS = 60_000;
const UPLOAD_MS = 600_000;
const MAX_REDIRECTS = 3;
const RETRIES = 4;

export function isLoopback(origin: string): boolean {
  return LOOPBACK.has(new URL(origin).hostname);
}

/** An origin has a scheme and a host, and nothing that could carry a credential or a path. */
function toOrigin(text: string, label: string): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new SafeError(`The ${label} address was not understood.`, EXIT.usage);
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new SafeError(`The ${label} address must be an origin only.`, EXIT.usage);
  return url;
}

/** This machine, or a dome-ml.org site over HTTPS. Another host is a reviewed code change. */
export function registryOrigin(text: string): string {
  const url = toOrigin(text, 'Registry');
  const local = LOOPBACK.has(url.hostname) && /^https?:$/.test(url.protocol);
  const site =
    url.protocol === 'https:' && !url.port && /^([a-z0-9-]+\.)*dome-ml\.org$/.test(url.hostname);
  if (!local && !site)
    throw new SafeError(
      'The Registry must be on this machine, or an https address of dome-ml.org.',
      EXIT.usage,
    );
  return url.origin;
}

/** Zenodo, its sandbox, or a stand-in on this machine for the tests. The command line has no option for the last. */
export function zenodoOrigin(text: string): string {
  const url = toOrigin(text, 'Zenodo');
  if (url.origin !== ZENODO && url.origin !== ZENODO_SANDBOX && !LOOPBACK.has(url.hostname))
    throw new SafeError('Only zenodo.org and sandbox.zenodo.org may be called.');
  return url.origin;
}

export class HttpError extends SafeError {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface ClientOptions {
  /** Already checked by registryOrigin or zenodoOrigin. The client talks to nothing else. */
  origin: string;
  token?: string;
  /** Without this, anything but GET is refused before it is sent. */
  write?: boolean;
  /** GET only, and only to the same origin. */
  followRedirects?: boolean;
  perSecond?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  retryMs?: number;
}

export interface Answer {
  status: number;
  date: string | null;
  bytes: Buffer;
}

type Method = 'GET' | 'PUT' | 'POST' | 'DELETE';
type Body = { json?: unknown; bytes?: Buffer };

export class Client {
  readonly #token: string | undefined;
  private next = 0;

  constructor(private readonly options: ClientOptions) {
    this.#token = options.token;
  }

  get origin(): string {
    return this.options.origin;
  }

  async json(method: Method, path: string, body: Body = {}): Promise<unknown> {
    const { bytes } = await this.send(method, path, body);
    try {
      return JSON.parse(bytes.toString('utf8'));
    } catch {
      throw new SafeError(`${method} ${this.shown(path)} gave something that is not JSON.`);
    }
  }

  async send(method: Method, path: string, body: Body = {}): Promise<Answer> {
    if (method !== 'GET' && !this.options.write)
      throw new SafeError(`${method} was stopped, because this is a read only step.`);
    // A write is never repeated. It may have worked although its answer was lost.
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once(method, path, body);
      } catch (err) {
        const wait = err instanceof Retry && method === 'GET' && attempt < RETRIES ? err.waitMs : -1;
        if (wait < 0) throw err instanceof Retry ? err.cause : err;
        const delay = wait || (this.options.retryMs ?? 1000) * 2 ** attempt;
        await pause(delay, undefined, { signal: this.options.signal }).catch(() => {
          throw stopped();
        });
      }
    }
  }

  private async once(method: Method, path: string, body: Body): Promise<Answer> {
    let url = this.url(path);
    for (let hops = 0; ; hops++) {
      await this.takeTurn();
      const response = await this.fetch(method, url, body);
      if (response.status >= 300 && response.status < 400) {
        void response.body?.cancel().catch(() => undefined);
        if (method !== 'GET' || !this.options.followRedirects || hops >= MAX_REDIRECTS)
          throw new SafeError(`${method} ${this.shown(path)} was redirected, which is refused.`);
        url = this.url(response.headers.get('location') ?? '', url);
        continue;
      }
      const bytes = await this.read(response, method, path);
      if (response.ok)
        return { status: response.status, date: response.headers.get('date'), bytes };
      const error = new HttpError(
        `${method} ${this.shown(path)} failed with status ${response.status}${this.reason(bytes)}.`,
        response.status,
      );
      if (response.status === 429 || response.status >= 500) {
        const seconds = Number(response.headers.get('retry-after'));
        throw new Retry(error, seconds > 0 ? Math.min(seconds, 60) * 1000 : 0);
      }
      throw error;
    }
  }

  private async fetch(method: Method, url: URL, body: Body): Promise<Response> {
    const limit = this.options.timeoutMs ?? (body.bytes ? UPLOAD_MS : READ_MS);
    const signals = [AbortSignal.timeout(limit)];
    if (this.options.signal) signals.push(this.options.signal);
    const headers: Record<string, string> = { 'user-agent': 'dome-registry-archive/3' };
    // The only place the token is used.
    if (this.#token) headers.authorization = `Bearer ${this.#token}`;
    if (body.json !== undefined) headers['content-type'] = 'application/json';
    if (body.bytes) headers['content-type'] = 'application/octet-stream';
    try {
      return await fetch(url, {
        method,
        headers,
        redirect: 'manual',
        signal: AbortSignal.any(signals),
        body: body.bytes
          ? new Uint8Array(body.bytes)
          : body.json === undefined
            ? undefined
            : JSON.stringify(body.json),
      });
    } catch (err) {
      throw this.failure(err, method, url.pathname);
    }
  }

  private async read(response: Response, method: Method, path: string): Promise<Buffer> {
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      for await (const part of response.body ?? []) {
        size += part.length;
        if (size > MAX_BYTES) throw new SafeError(`The answer of ${this.shown(path)} is too large.`);
        parts.push(part);
      }
    } catch (err) {
      throw this.failure(err, method, path);
    }
    return Buffer.concat(parts);
  }

  private failure(err: unknown, method: string, path: string): unknown {
    if (err instanceof SafeError) return err;
    if (this.options.signal?.aborted) return stopped();
    const late = err instanceof Error && err.name === 'TimeoutError';
    const code = (err as { cause?: { code?: unknown } }).cause?.code;
    const why = late
      ? 'took too long'
      : `could not be completed${typeof code === 'string' && /^[A-Z_0-9]{1,40}$/.test(code) ? ` (${code})` : ''}`;
    return new Retry(
      new SafeError(`${method} ${this.shown(path)} at ${this.options.origin} ${why}.`),
      0,
    );
  }

  /** Every address is built here, so nothing can leave the one origin this client is for. */
  private url(path: string, base: URL | string = this.options.origin): URL {
    let url: URL | undefined;
    try {
      url = new URL(path, base);
    } catch {
      // Refused below.
    }
    if (!url || url.origin !== this.options.origin || url.username || url.password)
      throw new SafeError(`An address outside ${this.options.origin} was refused.`);
    return url;
  }

  private shown(path: string): string {
    return plain(path.split('?')[0]);
  }

  /** The reason the server gave, without the token should it ever repeat one. */
  private reason(bytes: Buffer): string {
    try {
      const { message } = JSON.parse(bytes.toString('utf8')) as { message?: unknown };
      const text = plain(Array.isArray(message) ? message.join(' ') : message).replace(/\.+$/, '');
      if (!text) return '';
      return this.#token && text.includes(this.#token) ? '' : `, "${text}"`;
    } catch {
      return '';
    }
  }

  private async takeTurn(): Promise<void> {
    const { perSecond, signal } = this.options;
    if (signal?.aborted) throw stopped();
    if (!perSecond) return;
    const now = Date.now();
    const wait = this.next - now;
    this.next = Math.max(now, this.next) + 1000 / perSecond;
    if (wait > 0)
      await pause(wait, undefined, { signal }).catch(() => {
        throw stopped();
      });
  }
}

const stopped = (): SafeError => new SafeError('Stopped.', EXIT.interrupted);

class Retry extends Error {
  constructor(
    override readonly cause: SafeError,
    readonly waitMs: number,
  ) {
    super('retry');
  }
}
