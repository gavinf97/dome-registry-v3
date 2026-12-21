import detailsSchema from '../../../../schema/details/v0.1.0/details.json';
import { CopilotReview, DetailType, DetailValue, KeptAnswer, KeptDetail, KeptRun, Task } from '../../app/core/api/types';
import { detailId } from '../../app/core/dome/details';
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
  task: Task;
  perAnswer: number;
  cancelledAt?: number;
  model: string;
  /** Set by a test, to end one run after three answers. */
  fails?: boolean;
  /** Set by a test, to end one run because the paper has no machine learning. */
  notMl?: boolean;
}

export const ALL_DETAILS = detailsSchema.groups.flatMap(({ path, details }) =>
  details.map((d) => ({ path, key: d.key, type: d.type as DetailType, id: detailId(path, d.key) })),
);

export const RUN_WARNINGS = [{ text: 'The paper has text that speaks to AI tools. No answer may rest on it. Check every answer against the paper.', pages: [4] }];
export const RUN_REVIEWS: CopilotReview[] = [
  { kind: 'contradiction', paths: ['dataset/splits', 'evaluation/method'], reason: 'The two answers give different numbers of test points.', changed: false },
  { kind: 'missed', paths: ['optimization/regularization'], reason: 'The methods name a weight penalty.', changed: true },
];

const KEY = 'example-run';
const LEAD_MS = 600;
const MISSING = ['optimization/parameters', 'dataset/redundancy', 'evaluation/confidence'];

/** Stands in for the signature that the API puts on each drafted answer. */
export const proofOf = (path: string, value: string, quote: string | null, page: number | null): string =>
  `v.${JSON.stringify([path, value, quote, page]).length}`;

const read = (): MockRun | null => JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
const write = (run: MockRun): void => sessionStorage.setItem(KEY, JSON.stringify(run));

export function startRun(entryId: string, task: Task, model: string): MockRun {
  const fails = !!sessionStorage.getItem('example-run-fails');
  sessionStorage.removeItem('example-run-fails');
  const notMl = !!sessionStorage.getItem('example-run-not-ml');
  sessionStorage.removeItem('example-run-not-ml');
  const run: MockRun = { model, fails, notMl, runId: `run-${Date.now()}`, entryId, task, startedAt: Date.now(), perAnswer: wait() ? 260 : 15 };
  write(run);
  return run;
}

export function cancelRun(): void {
  const run = read();
  if (run && stateOf(run) === 'running') write({ ...run, cancelledAt: Date.now() });
}

const sizeOf = (run: MockRun): number => (run.notMl ? 0 : run.fails ? 3 : run.task === 'details' ? DRAFTED_DETAILS.length : DOME_FIELDS.length);

const countAt = (run: MockRun, time: number): number =>
  Math.max(0, Math.min(sizeOf(run), Math.floor((time - run.startedAt - LEAD_MS) / run.perAnswer)));

export function stateOf(run: MockRun): KeptRun['state'] {
  if (run.cancelledAt) return 'cancelled';
  return countAt(run, Date.now()) < sizeOf(run) ? 'running' : run.fails || run.notMl ? 'failed' : 'done';
}

export function answersOf(run: MockRun): KeptAnswer[] {
  return DOME_FIELDS.slice(0, countAt(run, run.cancelledAt ?? Date.now())).map((field) => {
    const draft = draftFor(field.path, 0, MISSING);
    return { document: 0, ...draft, proof: proofOf(field.path, draft.value, draft.quote, draft.page) };
  });
}

/** What the example paper reports. The other details are left out, as on the server. */
const DRAFTED_DETAILS: { id: string; value: DetailValue }[] = [
  { id: 'dataset/provenance#sources', value: ['ExampleProt, release of March 2025'] },
  { id: 'dataset/splits#validationUsed', value: 'yes' },
  { id: 'dataset/splits#validationPoints', value: 1184 },
  { id: 'dataset/availability#isPublic', value: 'yes' },
  { id: 'dataset/availability#links', value: ['https://data.example.org/foldmosaic'] },
  { id: 'dataset/availability#licences', value: ['CC-BY-4.0'] },
  { id: 'optimization/regularization#techniques', value: ['dropout', 'early stopping'] },
  { id: 'model/output#types', value: ['classification'] },
  { id: 'evaluation/confidence#hasIntervals', value: 'not_reported' },
];

export function detailsOf(run: MockRun): KeptDetail[] {
  return DRAFTED_DETAILS.slice(0, countAt(run, run.cancelledAt ?? Date.now())).map(({ id, value }) => {
    const [path, key] = id.split('#');
    const quote = value === 'not_reported' ? null : `The paper says this about ${key}.`;
    return { path, key, value, quote, page: quote ? 4 : null, document: 0, quoteVerified: quote !== null, proof: 'v.details' };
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
    model: run.model,
    promptVersion: run.task === 'details' ? 'details@1.0.0' : 'large@1.0.0',
    startedAt: new Date(run.startedAt).toISOString(),
    ...(state === 'running' ? {} : { finishedAt: new Date().toISOString() }),
    expiresAt: new Date(run.startedAt + 365 * 86_400_000).toISOString(),
    task: run.task,
    ...(run.task === 'details' ? { details: detailsOf(run) } : { answers: answersOf(run), warnings: RUN_WARNINGS, reviews: state === 'done' ? RUN_REVIEWS : [] }),
  };
}
