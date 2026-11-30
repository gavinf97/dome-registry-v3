import { AnswerPatch, CopilotEvent, WorkingCopy } from '../api/types';
import { DOME_FIELDS } from '../dome/fields';
import { savedValue } from './editor-state';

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
      return { ...run, runId: event.runId, model: event.model, stage: 'Reading the paper' };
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

/**
 * What to save from a run. Text a person wrote is never replaced: those fields are returned
 * separately so the page can say which answers were left alone.
 */
export function answersToSave(
  run: RunState,
  copy: WorkingCopy,
): { answers: AnswerPatch[]; kept: string[] } {
  const answers: AnswerPatch[] = [];
  const kept: string[] = [];
  for (const field of DOME_FIELDS) {
    const drafted = run.answers.get(field.path);
    if (!drafted) continue;
    const provenance = copy.provenance[field.path];
    const existing = savedValue(copy, field.path).trim();
    const replaceable = !existing || (provenance?.source === 'copilot' && !provenance.accepted);
    if (!replaceable) {
      kept.push(field.path);
      continue;
    }
    answers.push({
      path: field.path,
      value: drafted.value,
      source: 'copilot',
      accepted: false,
      ...(run.runId ? { runId: run.runId } : {}),
      ...(drafted.quote ? { quote: drafted.quote } : {}),
      ...(drafted.page !== null ? { page: drafted.page } : {}),
    });
  }
  return { answers, kept };
}
