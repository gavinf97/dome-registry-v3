import { KeptAnswer, KeptRun } from '../../app/core/api/types';
import { DOME_FIELDS } from '../../app/core/dome/fields';
import { draftFor } from './data';
import { wait } from './persona';

/**
 * Copilot runs that go on by the clock, as on the server, so closing a page does not stop them.
 * Kept for the tab, so a reload finds them again.
 */
interface MockRun {
  runId: string;
  entryId: string;
  startedAt: number;
  perAnswer: number;
  cancelledAt?: number;
}

const KEY = 'example-run';
const LEAD_MS = 600;
const MISSING = ['optimization/parameters', 'dataset/redundancy', 'evaluation/confidence'];

/** Stands in for the signature that the API puts on each drafted answer. */
export const proofOf = (path: string, value: string, quote: string | null, page: number | null): string =>
  `v.${JSON.stringify([path, value, quote, page]).length}`;

const read = (): MockRun | null => JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
const write = (run: MockRun): void => sessionStorage.setItem(KEY, JSON.stringify(run));

export function startRun(entryId: string): MockRun {
  const run = { runId: `run-${Date.now()}`, entryId, startedAt: Date.now(), perAnswer: wait() ? 260 : 15 };
  write(run);
  return run;
}

export function cancelRun(): void {
  const run = read();
  if (run && stateOf(run) === 'running') write({ ...run, cancelledAt: Date.now() });
}

const countAt = (run: MockRun, time: number): number =>
  Math.max(0, Math.min(DOME_FIELDS.length, Math.floor((time - run.startedAt - LEAD_MS) / run.perAnswer)));

export function stateOf(run: MockRun): KeptRun['state'] {
  if (run.cancelledAt) return 'cancelled';
  return countAt(run, Date.now()) < DOME_FIELDS.length ? 'running' : 'done';
}

export function answersOf(run: MockRun): KeptAnswer[] {
  return DOME_FIELDS.slice(0, countAt(run, run.cancelledAt ?? Date.now())).map((field) => {
    const draft = draftFor(field.path, 0, MISSING);
    return { document: 0, ...draft, proof: proofOf(field.path, draft.value, draft.quote, draft.page) };
  });
}

export function current(): MockRun | null {
  return read();
}

export function latestRun(entryId: string): KeptRun | null {
  const run = read();
  if (!run || run.entryId !== entryId) return null;
  const state = stateOf(run);
  return {
    runId: run.runId,
    state,
    model: 'deepseek-flash',
    startedAt: new Date(run.startedAt).toISOString(),
    ...(state === 'running' ? {} : { finishedAt: new Date().toISOString() }),
    expiresAt: new Date(run.startedAt + 30 * 86_400_000).toISOString(),
    answers: answersOf(run),
  };
}
