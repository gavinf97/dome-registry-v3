import { AnswerPatch, CopilotEvent, KeptAnswer, KeptRun, WorkingCopy } from '../api/types';
import { DOME_FIELDS } from '../dome/fields';
import { isDrafted } from '../dome/labels';
import { sameText, savedValue } from './editor-state';

export type QuestionState = 'waiting' | 'drafted' | 'unverified' | 'missing';

export interface RunState {
  stage: string;
  runId: string;
  model: string;
  answers: Map<string, Extract<CopilotEvent, { type: 'answer' }>>;
  notMachineLearning: string;
  problems: string[];
  failed: string;
  finished: boolean;
}

export function newRun(): RunState {
  return {
    stage: 'Sending the paper',
    runId: '',
    model: '',
    answers: new Map(),
    notMachineLearning: '',
    problems: [],
    failed: '',
    finished: false,
  };
}

/** Folds one event into the run. Unknown event types are ignored. */
export function applyEvent(run: RunState, event: CopilotEvent): RunState {
  switch (event.type) {
    case 'started':
      // The first stage arrives before this event, so the stage is left as it is.
      return { ...run, runId: event.runId, model: event.model };
    case 'stage':
      return { ...run, stage: event.message };
    case 'gate':
      return event.isMachineLearning ? run : { ...run, notMachineLearning: event.reason };
    case 'answer':
      return { ...run, answers: new Map(run.answers).set(event.path, event) };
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

export function questionState(run: RunState, path: string): QuestionState {
  const answer = run.answers.get(path);
  if (!answer) return 'waiting';
  if (answer.quote === null) return 'missing';
  return answer.quoteVerified ? 'drafted' : 'unverified';
}

/** A run that was read back, in the same form as one that streams in. */
export function fromKept(kept: KeptRun): RunState {
  const answers: RunState['answers'] = new Map();
  for (const answer of kept.answers) answers.set(answer.path, { ...answer, type: 'answer' });
  return {
    ...newRun(),
    stage: kept.state === 'running' ? 'DOME Copilot is still drafting' : 'Finished',
    runId: kept.runId,
    model: kept.model,
    answers,
    finished: kept.state !== 'running',
  };
}

/** Exactly as Copilot sent it. The server checks `proof` and drops evidence that was changed. */
function toPatch(answer: KeptAnswer, runId: string): AnswerPatch {
  return {
    path: answer.path,
    value: answer.value,
    source: 'copilot',
    accepted: false,
    ...(runId ? { runId } : {}),
    ...(answer.quote ? { quote: answer.quote } : {}),
    ...(answer.page !== null ? { page: answer.page } : {}),
    ...(answer.proof ? { proof: answer.proof } : {}),
  };
}

/**
 * What to save while a run goes on. Text a person wrote or edited is never replaced: those fields
 * are returned separately, so the page can say which answers were left alone.
 */
export function answersToSave(
  run: RunState,
  copy: WorkingCopy,
  handled: ReadonlySet<string> = new Set(),
): { answers: AnswerPatch[]; kept: string[] } {
  const answers: AnswerPatch[] = [];
  const kept: string[] = [];
  for (const field of DOME_FIELDS) {
    const drafted = run.answers.get(field.path);
    if (!drafted || handled.has(field.path)) continue;
    const provenance = copy.provenance[field.path];
    const existing = savedValue(copy, field.path);
    if (sameText(existing, drafted.value) && isDrafted(provenance)) continue;
    const untouchedDraft = isDrafted(provenance) && !provenance.accepted && !provenance.edited;
    if (existing.trim() && !untouchedDraft) kept.push(field.path);
    else answers.push(toPatch(drafted, run.runId));
  }
  return { answers, kept };
}

/** What to offer from a run that ended: answers for fields that are empty and were never filled. */
export function missingAnswers(
  run: KeptRun,
  copy: WorkingCopy,
  handled: ReadonlySet<string>,
): AnswerPatch[] {
  const { answers } = fromKept(run);
  return DOME_FIELDS.flatMap((field) => {
    const drafted = answers.get(field.path);
    if (!drafted || handled.has(field.path) || savedValue(copy, field.path).trim()) return [];
    return [toPatch(drafted, run.runId)];
  });
}
