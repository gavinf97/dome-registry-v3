import { DOME_FIELD_PATHS } from '../scoring/fields';
import { parseDetail } from '../details/values';
import { WARNINGS } from './warnings';

type Check = (value: unknown) => boolean;
const text =
  (max: number): Check =>
  (v) =>
    typeof v === 'string' && v.length <= max;
const orNull =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const count: Check = (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e9;
const bool: Check = (v) => typeof v === 'boolean';
const money: Check = (v) => typeof v === 'number' && v >= 0 && v < 1e6;
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    typeof v === 'string' && values.includes(v);

const paths: Check = (v) =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.length <= DOME_FIELD_PATHS.length &&
  v.every((path) => typeof path === 'string' && DOME_FIELD_PATHS.includes(path));

/** The events in contracts/copilot-events.md. A line that does not fit is not passed on. */
const EVENTS: Record<string, Record<string, Check>> = {
  started: { model: text(100), promptVersion: text(100), pages: count, characters: count },
  stage: {
    stage: oneOf('reading', 'indexing', 'checking', 'drafting', 'reviewing'),
    message: text(500),
  },
  gate: { isMachineLearning: bool, reason: text(500) },
  answer: {
    path: (v) => typeof v === 'string' && DOME_FIELD_PATHS.includes(v),
    value: text(5000),
    quote: orNull(text(1000)),
    page: orNull(count),
    document: count,
    quoteVerified: bool,
  },
  warning: {
    code: oneOf(...Object.keys(WARNINGS)),
    message: text(500),
    document: count,
    page: orNull(count),
  },
  review: {
    kind: oneOf(
      'wrong',
      'unsupported',
      'contradiction',
      'repeated',
      'wrong_field',
      'missed',
      'other_model',
    ),
    paths,
    reason: text(300),
    changed: bool,
  },
  publication: {
    field: oneOf('title', 'authors', 'year', 'doi', 'pmid', 'pmcid'),
    value: text(20_000),
    page: orNull(count),
  },
  // The value is checked against schema/details below, with its path and key.
  detail: {
    path: text(100),
    key: text(100),
    value: () => true,
    quote: orNull(text(1000)),
    page: orNull(count),
    document: count,
    quoteVerified: bool,
  },
  progress: { done: count, total: count },
  usage: { inputTokens: count, outputTokens: count, costUsd: orNull(money) },
  error: {
    code: oneOf(
      'bad_pdf',
      'no_text',
      'not_ml',
      'key_refused',
      'quota',
      'provider_down',
      'too_long',
      'cost_cap',
      'internal',
    ),
    message: text(500),
    fatal: bool,
  },
  done: { answers: count },
};

export type Task = 'answers' | 'details';
/** The event that one task sends and the other must not. */
const OTHER: Record<Task, string> = { answers: 'detail', details: 'answer' };

export type CopilotEvent = { type: string } & Record<string, unknown>;

/** Reads one line. Null when it is not an event of this task, or has a field we do not know. */
export function parseEvent(line: string, task: Task): CopilotEvent | null {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const { type, ...rest } = data as Record<string, unknown>;
  if (typeof type !== 'string' || !Object.hasOwn(EVENTS, type) || type === OTHER[task]) return null;
  const shape = EVENTS[type]!;
  const names = Object.keys(shape);
  if (Object.keys(rest).length !== names.length) return null;
  if (!names.every((name) => Object.hasOwn(rest, name) && shape[name]!(rest[name]))) return null;
  if (type !== 'detail') return { type, ...rest };
  // In the form it will be saved in, so that the proof still fits when it comes back.
  const parsed = parseDetail(rest.path as string, rest.key as string, rest.value);
  if ('problem' in parsed || parsed.value === null) return null;
  return { type, ...rest, value: parsed.value };
}

const MAX_LINE = 64 * 1024;
const MAX_TOTAL = 4 * 1024 * 1024;

/** Splits a byte stream into lines, with a limit on each line and on the whole stream. */
export async function* lines(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = '';
  let total = 0;
  for await (const chunk of body) {
    total += chunk.byteLength;
    rest += decoder.decode(chunk, { stream: true });
    if (total > MAX_TOTAL) throw new Error('The stream is too long');
    let end: number;
    while ((end = rest.indexOf('\n')) >= 0) {
      const line = rest.slice(0, end).trim();
      rest = rest.slice(end + 1);
      if (line) yield line;
    }
    if (rest.length > MAX_LINE) throw new Error('A line is too long');
  }
  if (rest.trim()) yield rest.trim();
}
