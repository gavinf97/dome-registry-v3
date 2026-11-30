import type { Types } from 'mongoose';
import { checkAnswer } from '../common/copilot-proof';
import type { AnswerProvenance, CopilotRun } from '../models';
import { isDrafted, needsAcceptance, Problem } from '../schema-document/submission-rules';
import type { DomeContent } from '../scoring/fields';
import type { AnswerInputDto } from './dto/inputs';
import { clean } from './text';

export interface Answers {
  content: DomeContent;
  provenance: Record<string, AnswerProvenance>;
}

export interface AnswerContext {
  actorId: Types.ObjectId;
  /** A token writes drafts only. A curator is anyone who edits an entry they do not own. */
  editor: 'owner' | 'curator' | 'token';
  /** Copilot runs that belong to the actor and to this entry. */
  runs: ReadonlyMap<string, Pick<CopilotRun, '_id' | 'model' | 'promptVersion'>>;
  now: Date;
  /** Checks the evidence that came back through the browser. */
  proofKey: string;
}

export interface AppliedAnswers extends Answers {
  changed: string[];
  problems: Problem[];
}

type Outcome = { value: string; provenance?: AnswerProvenance } | { problem: string };

/** Applies named answers and records where each one came from. Nothing else is touched. */
export function applyAnswers(
  current: Answers,
  answers: readonly AnswerInputDto[],
  context: AnswerContext,
): AppliedAnswers {
  const result: AppliedAnswers = {
    content: structuredClone(current.content),
    provenance: { ...current.provenance },
    changed: [],
    problems: [],
  };
  for (const answer of answers) {
    const [section, field] = answer.path.split('/') as [keyof DomeContent, string];
    const before = current.content[section][field] ?? '';
    const previous = current.provenance[answer.path];
    const outcome = decide(answer, before, previous, context);
    if ('problem' in outcome) {
      result.problems.push({ path: answer.path, message: outcome.problem });
      continue;
    }
    result.content[section][field] = outcome.value;
    if (outcome.provenance) result.provenance[answer.path] = outcome.provenance;
    else delete result.provenance[answer.path];
    if (outcome.value !== before || outcome.provenance !== previous)
      result.changed.push(answer.path);
  }
  return result;
}

function decide(
  answer: AnswerInputDto,
  before: string,
  previous: AnswerProvenance | undefined,
  context: AnswerContext,
): Outcome {
  const value = clean(answer.value);
  if (context.editor === 'token') return tokenDraft(answer, value, before, previous);
  if (value === '') return { value, provenance: undefined };
  if (context.editor === 'curator') return curatorEdit(answer, value, before, previous, context);
  return ownerEdit(answer, value, before, previous, context);
}

const accepted = (c: AnswerContext): Pick<AnswerProvenance, 'acceptedBy' | 'acceptedAt'> => ({
  acceptedBy: c.actorId,
  acceptedAt: c.now,
});

function withoutAcceptance(provenance: AnswerProvenance): AnswerProvenance {
  const kept = { ...provenance };
  delete kept.acceptedBy;
  delete kept.acceptedAt;
  return kept;
}

const evidence = (a: AnswerInputDto): Pick<AnswerProvenance, 'quote' | 'page'> => ({
  ...(a.quote ? { quote: clean(a.quote) } : {}),
  ...(a.page ? { page: a.page } : {}),
});

/** Evidence counts only when it is exactly what Copilot sent. Anything else was edited. */
function provenEvidence(a: AnswerInputDto, key: string): Partial<AnswerProvenance> {
  const { path, value, quote = null, page = null } = a;
  const proven = checkAnswer(key, { runId: a.runId!, path, value, quote, page }, a.proof);
  if (!proven) return { edited: true };
  return quote ? { ...evidence(a), quoteVerified: proven.quoteVerified } : {};
}

/** An agent may fill an empty answer or replace its own draft. It may not replace a person's text. */
function tokenDraft(
  answer: AnswerInputDto,
  value: string,
  before: string,
  previous: AnswerProvenance | undefined,
): Outcome {
  if (value === before) return { value, provenance: previous };
  if (before !== '' && !needsAcceptance(previous))
    return { problem: 'A person wrote or accepted this answer. Change it on the website.' };
  if (value === '') return { value, provenance: undefined };
  return { value, provenance: { source: 'agent_skill', ...evidence(answer) } };
}

function curatorEdit(
  answer: AnswerInputDto,
  value: string,
  before: string,
  previous: AnswerProvenance | undefined,
  context: AnswerContext,
): Outcome {
  if (value !== before && answer.source === 'copilot' && answer.runId)
    return newDraft(answer, value, previous, context);
  if (value !== before) return { value, provenance: { source: 'curator', ...accepted(context) } };
  if (answer.accepted && previous && needsAcceptance(previous))
    return { value, provenance: { ...previous, ...accepted(context) } };
  return { value, provenance: previous };
}

function ownerEdit(
  answer: AnswerInputDto,
  value: string,
  before: string,
  previous: AnswerProvenance | undefined,
  context: AnswerContext,
): Outcome {
  if (value === before) return { value, provenance: review(answer, previous, context) };
  if (answer.source === 'copilot' || answer.source === 'agent_skill')
    return newDraft(answer, value, previous, context);
  // Text that began as a draft keeps that origin when a person edits it.
  if (previous && isDrafted(previous)) return { value, provenance: edited(previous, context) };
  return { value, provenance: { source: 'manual', ...accepted(context) } };
}

/** The text is the same, so only acceptance can change. */
function review(
  answer: AnswerInputDto,
  previous: AnswerProvenance | undefined,
  context: AnswerContext,
): AnswerProvenance | undefined {
  if (!previous || !isDrafted(previous) || answer.accepted === undefined) return previous;
  if (answer.accepted === Boolean(previous.acceptedBy)) return previous;
  return answer.accepted ? { ...previous, ...accepted(context) } : withoutAcceptance(previous);
}

function newDraft(
  answer: AnswerInputDto,
  value: string,
  previous: AnswerProvenance | undefined,
  context: AnswerContext,
): Outcome {
  const acceptance = answer.accepted ? accepted(context) : {};
  const sameRun = previous?.runId && answer.runId === String(previous.runId);
  if (previous && isDrafted(previous) && (!answer.runId || sameRun)) {
    return { value, provenance: { ...withoutAcceptance(previous), edited: true, ...acceptance } };
  }
  if (answer.source === 'agent_skill')
    return { value, provenance: { source: 'agent_skill', ...evidence(answer), ...acceptance } };
  const run = answer.runId ? context.runs.get(answer.runId) : undefined;
  if (!run) return { problem: 'This draft does not belong to one of your Copilot runs.' };
  return {
    value,
    provenance: {
      source: 'copilot',
      runId: run._id,
      model: run.model,
      promptVersion: run.promptVersion,
      ...provenEvidence(answer, context.proofKey),
      ...acceptance,
    },
  };
}

const edited = (previous: AnswerProvenance, context: AnswerContext): AnswerProvenance => ({
  ...previous,
  edited: true,
  ...accepted(context),
});
