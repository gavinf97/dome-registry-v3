import { checkAnswer } from '../common/copilot-proof';
import type { AnswerProvenance } from '../models';
import type { Problem } from '../schema-document/submission-rules';
import type { DomeContent } from '../scoring/fields';
import type { AnswerInputDto } from './dto/inputs';
import { ChangeContext, decide } from './draft-rules';
import { clean } from './text';

export interface Answers {
  content: DomeContent;
  provenance: Record<string, AnswerProvenance>;
}

export interface AppliedAnswers extends Answers {
  changed: string[];
  problems: Problem[];
}

/** Applies named answers and records where each one came from. Nothing else is touched. */
export function applyAnswers(
  current: Answers,
  answers: readonly AnswerInputDto[],
  context: ChangeContext,
): AppliedAnswers {
  const result: AppliedAnswers = {
    content: structuredClone(current.content),
    provenance: { ...current.provenance },
    changed: [],
    problems: [],
  };
  for (const answer of answers) {
    const { path, quote = null, page = null, proof } = answer;
    const [section, field] = path.split('/') as [keyof DomeContent, string];
    const before = current.content[section][field] ?? '';
    const previous = current.provenance[path];
    const value = clean(answer.value);
    const decision = decide(
      {
        origin: answer,
        isSame: value === before,
        isEmpty: value === '',
        wasEmpty: before === '',
        prove: (runId) =>
          checkAnswer(context.proofKey, { runId, path, value: answer.value, quote, page }, proof),
      },
      previous,
      context,
    );
    if ('problem' in decision) {
      result.problems.push({ path, message: decision.problem });
      continue;
    }
    result.content[section][field] = value;
    if (decision.provenance) result.provenance[path] = decision.provenance;
    else delete result.provenance[path];
    if (value !== before || decision.provenance !== previous) result.changed.push(path);
  }
  return result;
}
