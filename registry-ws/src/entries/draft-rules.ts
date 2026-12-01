import type { Types } from 'mongoose';
import type { OriginDto } from '../details/dto';
import type { AnswerProvenance, CopilotRun } from '../models';
import { isDrafted, needsAcceptance } from '../schema-document/submission-rules';
import { clean } from './text';

export interface ChangeContext {
  actorId: Types.ObjectId;
  /** A token writes drafts only. A curator is anyone who edits an entry they do not own. */
  editor: 'owner' | 'curator' | 'token';
  /** Copilot runs that belong to the actor and to this entry. */
  runs: ReadonlyMap<string, Pick<CopilotRun, '_id' | 'model' | 'host' | 'promptVersion'>>;
  now: Date;
  /** Checks the evidence that came back through the browser. */
  proofKey: string;
}

/** A change to one value, whatever its type. The rules see only how it compares. */
export interface Change {
  origin: OriginDto;
  isSame: boolean;
  isEmpty: boolean;
  wasEmpty: boolean;
  /** Null when the value or its evidence is not exactly what Copilot sent in that run. */
  prove: (runId: string) => { quoteVerified: boolean } | null;
}

export type Decision = { provenance: AnswerProvenance | undefined } | { problem: string };

/** Decides whether a value may change and where it now comes from. Answers and details share it. */
export function decide(
  change: Change,
  previous: AnswerProvenance | undefined,
  context: ChangeContext,
): Decision {
  if (context.editor === 'token') return tokenDraft(change, previous);
  if (change.isEmpty) return { provenance: undefined };
  if (context.editor === 'curator') return curatorEdit(change, previous, context);
  return ownerEdit(change, previous, context);
}

const accepted = (c: ChangeContext): Pick<AnswerProvenance, 'acceptedBy' | 'acceptedAt'> => ({
  acceptedBy: c.actorId,
  acceptedAt: c.now,
});

function withoutAcceptance(provenance: AnswerProvenance): AnswerProvenance {
  const kept = { ...provenance };
  delete kept.acceptedBy;
  delete kept.acceptedAt;
  return kept;
}

const evidence = (o: OriginDto): Pick<AnswerProvenance, 'quote' | 'page'> => ({
  ...(o.quote ? { quote: clean(o.quote) } : {}),
  ...(o.page ? { page: o.page } : {}),
});

/** Evidence counts only when it is exactly what Copilot sent. Anything else was edited. */
function provenEvidence({ origin, prove }: Change, runId: string): Partial<AnswerProvenance> {
  const proven = prove(runId);
  if (!proven) return { edited: true };
  return origin.quote ? { ...evidence(origin), quoteVerified: proven.quoteVerified } : {};
}

/** An agent may fill an empty value or replace its own draft. It may not replace a person's work. */
function tokenDraft(change: Change, previous: AnswerProvenance | undefined): Decision {
  if (change.isSame) return { provenance: previous };
  if (!change.wasEmpty && !needsAcceptance(previous))
    return { problem: 'A person wrote or accepted this answer, so change it on the website.' };
  if (change.isEmpty) return { provenance: undefined };
  return { provenance: { source: 'agent_skill', ...evidence(change.origin) } };
}

function curatorEdit(
  change: Change,
  previous: AnswerProvenance | undefined,
  context: ChangeContext,
): Decision {
  const { origin, isSame } = change;
  if (!isSame && origin.source === 'copilot' && origin.runId)
    return newDraft(change, previous, context);
  // Reviewers and readers must still see that the text began as a draft.
  if (!isSame && previous && isDrafted(previous))
    return { provenance: { ...previous, edited: true, ...accepted(context) } };
  if (!isSame) return { provenance: { source: 'curator', ...accepted(context) } };
  if (origin.accepted && previous && needsAcceptance(previous))
    return { provenance: { ...previous, ...accepted(context) } };
  return { provenance: previous };
}

function ownerEdit(
  change: Change,
  previous: AnswerProvenance | undefined,
  context: ChangeContext,
): Decision {
  const { origin, isSame } = change;
  if (isSame) return { provenance: review(origin, previous, context) };
  if (origin.source === 'copilot' || origin.source === 'agent_skill')
    return newDraft(change, previous, context);
  // A value that began as a draft keeps that origin when a person edits it.
  if (previous && isDrafted(previous))
    return { provenance: { ...previous, edited: true, ...accepted(context) } };
  return { provenance: { source: 'manual', ...accepted(context) } };
}

/** The value is the same, so only acceptance can change. */
function review(
  origin: OriginDto,
  previous: AnswerProvenance | undefined,
  context: ChangeContext,
): AnswerProvenance | undefined {
  if (!previous || !isDrafted(previous) || origin.accepted === undefined) return previous;
  if (origin.accepted === Boolean(previous.acceptedBy)) return previous;
  return origin.accepted ? { ...previous, ...accepted(context) } : withoutAcceptance(previous);
}

function newDraft(
  change: Change,
  previous: AnswerProvenance | undefined,
  context: ChangeContext,
): Decision {
  const { origin } = change;
  const acceptance = origin.accepted ? accepted(context) : {};
  const sameRun = previous?.runId && origin.runId === String(previous.runId);
  if (previous && isDrafted(previous) && (!origin.runId || sameRun))
    return { provenance: { ...withoutAcceptance(previous), edited: true, ...acceptance } };
  if (origin.source === 'agent_skill')
    return { provenance: { source: 'agent_skill', ...evidence(origin), ...acceptance } };
  const run = origin.runId ? context.runs.get(origin.runId) : undefined;
  if (!run || !origin.runId)
    return { problem: 'This draft does not belong to one of your Copilot runs.' };
  return {
    provenance: {
      source: 'copilot',
      runId: run._id,
      model: run.model,
      ...(run.host ? { host: run.host } : {}),
      promptVersion: run.promptVersion,
      ...provenEvidence(change, origin.runId),
      ...acceptance,
    },
  };
}
