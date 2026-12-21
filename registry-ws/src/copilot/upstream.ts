import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import type { Task } from './events';
import { readModes } from './modes';
import type { CopilotMode, Mode } from './modes';
import { StoredPdf } from './upload';

export interface BuiltinHealth {
  id: string;
  model: string;
  available: boolean;
}

export interface CopilotHealth {
  defaultModel: string;
  defaultAvailable: boolean;
  /** The built-in models the service can run. An older service sends only the first, as defaultModel. */
  defaults: BuiltinHealth[];
  promptVersion: string;
  /** True when model-relay and its proxy answer. */
  relayAvailable: boolean;
  /** The ways the service drafts, with the version of the words of each. An older service sends none. */
  modes: CopilotMode[];
}

export interface ExtractInput {
  request: {
    runId: string;
    task: Task;
    provider: 'default:deepseek' | 'default:ai4eosc' | 'own';
    baseUrl?: string;
    model?: string;
    /** Lets model-relay call the host of baseUrl. Known hosts need none. */
    ticket?: string;
    title?: string;
    /** Asks for the title, authors, year and identifiers too. */
    publication?: boolean;
    /** How to draft with an own model. A service that lists no modes reads the old number instead. */
    mode?: Mode;
    pipeline?: string;
    maxCostUsd: number;
  };
  pdfs: StoredPdf[];
  text?: string;
  modelKey?: string;
}

/** Only well formed entries with a known id, each id once. */
const readDefaults = (items: unknown[]): BuiltinHealth[] => {
  const seen = new Set<string>();
  const out: BuiltinHealth[] = [];
  for (const item of items.slice(0, 10)) {
    const { id, model, available } = (item ?? {}) as Partial<BuiltinHealth>;
    if (typeof id !== 'string' || !/^[a-z0-9]{1,30}$/.test(id) || seen.has(id)) continue;
    if (typeof model !== 'string') continue;
    seen.add(id);
    out.push({ id, model: model.slice(0, 100), available: available === true });
  }
  return out;
};

/** The service did not start the run, so nothing was spent. */
export class NotStarted extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const HEALTH_MS = 4000;
const CACHE_MS = 10_000;
const UNREACHED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);
/** Sentences we wrote in registry-copilot. Any other text from it is not passed on. */
const DETAILS = new Set([
  'Copilot is busy, please try again in a few minutes.',
  "Copilot's own model is not available.",
  'Add your key for this provider.',
  'Add the name of the model.',
  'This address cannot be used.',
  'A file is larger than 20 MB.',
  'A file is not a PDF.',
  'The upload is too large.',
  'The text is too long.',
]);

/** Sentences of registry-copilot about a list of models. Any other text is not passed on. */
const LIST_DETAILS = new Set([
  'Add your key for this provider.',
  'This address cannot be used.',
  'The provider did not accept the key, so check it.',
  'This address does not list its models, so type the model name instead.',
  'The provider is busy, so wait a moment or type the model name.',
  'The provider could not list its models, so type the model name.',
  'The list of models is too long to read.',
  'The provider sent a list that could not be read, so type the name.',
  'This address could not be reached, so check it and try again later.',
]);
const LIST_MS = 45_000;
const MAX_NAMES = 5000;
const NAME = /^(?!.*(?:\/\/|\.\.))[A-Za-z0-9@](?:[A-Za-z0-9._:/@+-]{0,198}[A-Za-z0-9])?$/;

/** Calls registry-copilot. No error from here holds a header, a key or a response body. */
@Injectable()
export class CopilotClient {
  private cached?: { at: number; value: CopilotHealth | null };
  /** One read at a time, however many requests wait for it. */
  private reading?: Promise<CopilotHealth | null>;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get configured(): boolean {
    return Boolean(this.config.copilot.url && this.config.copilot.sharedKey);
  }

  async health(): Promise<CopilotHealth | null> {
    if (!this.configured) return null;
    if (this.cached && Date.now() - this.cached.at < CACHE_MS) return this.cached.value;
    this.reading ??= this.readHealth()
      .then((value) => {
        this.cached = { at: Date.now(), value };
        return value;
      })
      .finally(() => (this.reading = undefined));
    return this.reading;
  }

  private async readHealth(): Promise<CopilotHealth | null> {
    try {
      const res = await fetch(new URL('/health', this.config.copilot.url), {
        redirect: 'error',
        signal: AbortSignal.timeout(HEALTH_MS),
      });
      const body = (await res.json()) as Partial<CopilotHealth>;
      const ok =
        res.ok && typeof body.defaultModel === 'string' && typeof body.promptVersion === 'string';
      if (!ok) return null;
      const defaultModel = body.defaultModel!.slice(0, 100);
      const defaultAvailable = body.defaultAvailable === true;
      return {
        defaultModel,
        defaultAvailable,
        defaults: Array.isArray(body.defaults)
          ? readDefaults(body.defaults)
          : [{ id: 'deepseek', model: defaultModel, available: defaultAvailable }],
        promptVersion: body.promptVersion!.slice(0, 100),
        relayAvailable: body.relayAvailable === true,
        modes: readModes(body.modes),
      };
    } catch {
      return null;
    }
  }

  /** Streams the files from disk and returns the event stream. */
  async extract(input: ExtractInput, signal: AbortSignal): Promise<AsyncIterable<Uint8Array>> {
    const boundary = `registry${randomBytes(16).toString('hex')}`;
    const headers: Record<string, string> = {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'X-Copilot-Key': this.config.copilot.sharedKey ?? '',
    };
    if (input.modelKey) headers['X-Model-Key'] = input.modelKey;
    let res: globalThis.Response | null = null;
    let code: string | undefined;
    try {
      res = await fetch(new URL('/extract', this.config.copilot.url), {
        method: 'POST',
        headers,
        body: ReadableStream.from(parts(boundary, input)),
        duplex: 'half',
        redirect: 'error',
        signal,
      });
    } catch (err) {
      // Only the code is kept. The error itself can hold the request.
      code = (err as { cause?: { code?: string } }).cause?.code;
    }
    if (!res) {
      if (code && UNREACHED.has(code)) throw new NotStarted(503, 'Copilot is not available.');
      throw new Error('The Copilot service did not answer');
    }
    if (res.status !== 200 || !res.body) throw await this.refusal(res);
    return res.body;
  }

  /** The models at an address, or NotStarted with a sentence that is safe to show. */
  async models(baseUrl: string, key: string, ticket?: string): Promise<string[]> {
    let res: globalThis.Response;
    try {
      res = await fetch(new URL('/models', this.config.copilot.url), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Copilot-Key': this.config.copilot.sharedKey ?? '',
          'X-Model-Key': key,
        },
        body: JSON.stringify({ baseUrl, ...(ticket ? { ticket } : {}) }),
        redirect: 'error',
        signal: AbortSignal.timeout(LIST_MS),
      });
    } catch {
      throw new NotStarted(503, 'Copilot is not available, please try again later.');
    }
    let body: { models?: unknown; detail?: unknown } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      body = {};
    }
    if (res.status === 200 && Array.isArray(body.models))
      return body.models
        .slice(0, MAX_NAMES)
        .filter((m): m is string => typeof m === 'string' && NAME.test(m));
    const known = typeof body.detail === 'string' && LIST_DETAILS.has(body.detail);
    if (known) throw new NotStarted(res.status === 400 ? 400 : 502, body.detail as string);
    throw new NotStarted(503, 'Copilot is not available, please try again later.');
  }

  private async refusal(res: globalThis.Response): Promise<NotStarted> {
    let detail: unknown;
    try {
      detail = ((await res.json()) as { detail?: unknown }).detail;
    } catch {
      detail = undefined;
    }
    const known = typeof detail === 'string' && DETAILS.has(detail) ? detail : undefined;
    const status = [400, 413, 415].includes(res.status) && known ? res.status : 503;
    return new NotStarted(status, known ?? 'Copilot is not available, please try again later.');
  }
}

async function* parts(boundary: string, input: ExtractInput): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  const head = (name: string, extra = ''): Uint8Array =>
    encoder.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"${extra}\r\n\r\n`,
    );
  const line = encoder.encode('\r\n');
  yield head('request');
  yield encoder.encode(JSON.stringify(input.request));
  yield line;
  for (const pdf of input.pdfs) {
    yield head('pdf', '; filename="paper.pdf"');
    for await (const chunk of createReadStream(pdf.path)) yield chunk as Uint8Array;
    yield line;
  }
  if (input.text !== undefined) {
    yield head('text');
    yield encoder.encode(input.text);
    yield line;
  }
  yield encoder.encode(`--${boundary}--\r\n`);
}
