import { AnswerPatch, CopilotEvent, CopilotReview, CopilotWarning, FoundPublication, DetailPatch, KeptAnswer, KeptDetail, KeptRun, Origin, Task, WorkingCopy } from '../api/types';
import { asText, detailId } from '../dome/details';
import { DOME_FIELDS } from '../dome/fields';
import { isDrafted } from '../dome/labels';
import { sameText, savedValue } from './editor-state';

export type QuestionState = 'waiting' | 'drafted' | 'unverified' | 'missing';

/** What a run drafted: an answer, or a detail when it has a key. */
export type Drafted = KeptAnswer | KeptDetail;
export type DraftPatch = AnswerPatch | DetailPatch;

/** The name a drafted value is saved under. */
export const draftId = (draft: { path: string; key?: string }): string =>
  draft.key === undefined ? draft.path : detailId(draft.path, draft.key);

/** The two lists of a save. */
export function asPatch(drafts: readonly DraftPatch[]): { answers?: AnswerPatch[]; details?: DetailPatch[] } {
  const answers = drafts.filter((d): d is AnswerPatch => !('key' in d));
  const details = drafts.filter((d): d is DetailPatch => 'key' in d);
  return { ...(answers.length ? { answers } : {}), ...(details.length ? { details } : {}) };
}

export interface RunState {
  task: Task;
  stage: string;
  runId: string;
  model: string;
  /** Such as `large@1.0.0`. Empty until the run starts. */
  promptVersion: string;
  /** By path, or by `path#key` for details. */
  drafts: Map<string, Drafted>;
  /** From the progress events. A details run leaves out what the paper does not report. */
  done: number;
  total: number;
  notMachineLearning: string;
  problems: string[];
  warnings: CopilotWarning[];
  reviews: CopilotReview[];
  publication: FoundPublication[];
  failed: string;
  finished: boolean;
}

export function newRun(task: Task = 'answers'): RunState {
  return {
    task,
    stage: 'Sending the paper',
    runId: '',
    model: '',
    promptVersion: '',
    drafts: new Map(),
    done: 0,
    total: 0,
    notMachineLearning: '',
    problems: [],
    warnings: [],
    reviews: [],
    publication: [],
    failed: '',
    finished: false,
  };
}

/** Folds one event into the run. Unknown event types are ignored. */
export function applyEvent(run: RunState, event: CopilotEvent): RunState {
  switch (event.type) {
    case 'started':
      // The first stage arrives before this event, so the stage is left as it is.
      return { ...run, runId: event.runId, model: event.model, promptVersion: event.promptVersion };
    case 'stage':
      return { ...run, stage: event.message };
    case 'gate':
      return event.isMachineLearning ? run : { ...run, notMachineLearning: event.reason };
    case 'answer':
    case 'detail': {
      const { type, ...draft } = event;
      const drafts = new Map(run.drafts).set(draftId(draft), draft as Drafted);
      return type === 'answer' ? { ...run, drafts, done: drafts.size } : { ...run, drafts };
    }
    case 'warning':
      return { ...run, warnings: withWarning(run.warnings, event.message, event.document ? null : event.page) };
    case 'review': {
      const { kind, paths, reason, changed } = event;
      return { ...run, reviews: [...run.reviews, { kind, paths, reason, changed }] };
    }
    case 'publication': {
      const { field, value, page } = event;
      return { ...run, publication: [...run.publication, { field, value, page }] };
    }
    case 'progress':
      return { ...run, done: Math.max(run.done, event.done), total: event.total };
    case 'error':
      return event.fatal
        ? { ...run, failed: event.message }
        : { ...run, problems: [...run.problems, event.message] };
    case 'done':
      return { ...run, finished: true, stage: 'Finished' };
    default:
      return run;
  }
}

/** Each sentence once, with all its pages. */
function withWarning(list: CopilotWarning[], text: string, page: number | null): CopilotWarning[] {
  const found = list.find((w) => w.text === text);
  if (!found) return [...list, { text, pages: page ? [page] : [] }];
  if (!page || found.pages.includes(page)) return list;
  return list.map((w) => (w === found ? { ...w, pages: [...w.pages, page].sort((a, b) => a - b) } : w));
}

export function questionState(run: RunState, path: string): QuestionState {
  const draft = run.drafts.get(path);
  if (!draft) return 'waiting';
  if (draft.quote === null) return 'missing';
  return draft.quoteVerified ? 'drafted' : 'unverified';
}

/** The drafts of a kept run, whichever task it had. */
export const keptDrafts = (kept: KeptRun): Drafted[] => (kept.task === 'details' ? kept.details : kept.answers) ?? [];

/** A run that was read back, in the same form as one that streams in. */
export function fromKept(kept: KeptRun): RunState {
  const drafts = new Map(keptDrafts(kept).map((draft): [string, Drafted] => [draftId(draft), draft]));
  return {
    ...newRun(kept.task),
    stage: kept.state === 'running' ? 'DOME Copilot is still drafting' : 'Finished',
    runId: kept.runId,
    model: kept.model,
    promptVersion: kept.promptVersion ?? '',
    drafts,
    done: drafts.size,
    warnings: kept.warnings ?? [],
    reviews: kept.reviews ?? [],
    publication: kept.publication ?? [],
    finished: kept.state !== 'running',
  };
}

/** Exactly as Copilot sent it. The server checks `proof` and drops evidence that was changed. */
function toPatch(draft: Drafted, runId: string): DraftPatch {
  const origin: Origin = {
    source: 'copilot',
    accepted: false,
    ...(runId ? { runId } : {}),
    ...(draft.quote ? { quote: draft.quote } : {}),
    ...(draft.page !== null ? { page: draft.page } : {}),
    ...(draft.proof ? { proof: draft.proof } : {}),
  };
  return 'key' in draft
    ? { path: draft.path, key: draft.key, value: draft.value, ...origin }
    : { path: draft.path, value: draft.value, ...origin };
}

/** In the order of the form. */
const inOrder = (run: RunState): [string, Drafted][] =>
  DOME_FIELDS.flatMap(({ path }) => [...run.drafts].filter(([, draft]) => draft.path === path));

/**
 * What to save while a run goes on. Text a person wrote or edited is never replaced: those fields
 * are returned separately, so the page can say which answers were left alone.
 */
export function draftsToSave(
  run: RunState,
  copy: WorkingCopy,
  handled: ReadonlySet<string> = new Set(),
): { drafts: DraftPatch[]; kept: string[] } {
  const drafts: DraftPatch[] = [];
  const kept: string[] = [];
  for (const [id, draft] of inOrder(run)) {
    if (handled.has(id)) continue;
    const provenance = copy.provenance[id];
    const existing = savedValue(copy, id);
    if (sameText(existing, asText(draft.value)) && isDrafted(provenance)) continue;
    const untouchedDraft = isDrafted(provenance) && !provenance.accepted && !provenance.edited;
    if (existing.trim() && !untouchedDraft) kept.push(id);
    else drafts.push(toPatch(draft, run.runId));
  }
  return { drafts, kept };
}

/** What to offer from a run that ended: drafts for fields that are empty and were never filled. */
export function missingDrafts(run: KeptRun, copy: WorkingCopy, handled: ReadonlySet<string>): DraftPatch[] {
  return inOrder(fromKept(run)).flatMap(([id, draft]) =>
    handled.has(id) || savedValue(copy, id).trim() ? [] : [toPatch(draft, run.runId)],
  );
}

/** True when the entry holds no answer, so a first draft would not meet anybody's words. */
export function isUntouched(copy: WorkingCopy): boolean {
  return DOME_FIELDS.every(({ path }) => !savedValue(copy, path).trim());
}

/** A copy that is with the reviewers, or that the person may not edit, is not changed. */
export function isOpen(copy: WorkingCopy): boolean {
  return copy.state !== 'submitted' && !!copy.can['entry.edit'];
}
