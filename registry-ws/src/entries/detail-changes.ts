import { BadRequestException } from '@nestjs/common';
import { canonicalJson } from '../common/signing';
import { checkDetail } from '../common/copilot-proof';
import type { DetailInputDto } from '../details/dto';
import { fullDetails } from '../details/read';
import { detailId, Details, DetailValue } from '../details/types';
import { parseDetail } from '../details/values';
import type { AnswerProvenance } from '../models';
import { LIMITS } from '../schema-document/limits';
import type { Problem } from '../schema-document/submission-rules';
import { ChangeContext, decide } from './draft-rules';

export type DetailChange = Pick<DetailInputDto, 'path' | 'key' | 'value'> & Partial<DetailInputDto>;

export interface AppliedDetails {
  details: Details;
  provenance: Record<string, AnswerProvenance>;
  changed: string[];
  problems: Problem[];
}

interface CheckedChange {
  input: DetailChange;
  id: string;
  value: DetailValue | null;
}

/** Wrong names and wrong types are faults of the request, so they give 400. */
function refuse(problems: Problem[]): void {
  if (problems.length)
    throw new BadRequestException({
      statusCode: 400,
      message: 'Some details are not in the form they need.',
      problems,
    });
}

function check(inputs: readonly DetailChange[]): CheckedChange[] {
  const problems: Problem[] = [];
  const checked: CheckedChange[] = [];
  const seen = new Set<string>();
  for (const input of inputs) {
    const id = detailId(input.path, input.key);
    const parsed = parseDetail(input.path, input.key, input.value);
    if (seen.has(id)) problems.push({ path: id, message: 'Each detail may appear once.' });
    else if ('problem' in parsed) problems.push({ path: id, message: parsed.problem });
    else checked.push({ input, id, value: parsed.value });
    seen.add(id);
  }
  refuse(problems);
  return checked;
}

const same = (a: DetailValue | null, b: DetailValue | null): boolean =>
  canonicalJson(a) === canonicalJson(b);

/** True when the raw value is of a kind that Copilot signs. */
const isSigned = (value: unknown): value is DetailValue =>
  typeof value === 'string' ||
  typeof value === 'number' ||
  (Array.isArray(value) && value.every((v) => typeof v === 'string'));

/** Applies named details, with the same rules on where a value came from as the answers. */
export function applyDetails(
  current: { details: Details; provenance: Record<string, AnswerProvenance> },
  inputs: readonly DetailChange[],
  context: ChangeContext,
): AppliedDetails {
  const result: AppliedDetails = {
    details: structuredClone(current.details),
    provenance: { ...current.provenance },
    changed: [],
    problems: [],
  };
  for (const { input, id, value } of check(inputs)) {
    const { path, key, quote = null, page = null, proof } = input;
    const before = current.details[path]?.[key] ?? null;
    const previous = current.provenance[id];
    const raw = input.value;
    const decision = decide(
      {
        origin: input,
        isSame: same(value, before),
        isEmpty: value === null,
        wasEmpty: before === null,
        prove: (runId) =>
          isSigned(raw)
            ? checkDetail(context.proofKey, { runId, path, key, value: raw, quote, page }, proof)
            : null,
      },
      previous,
      context,
    );
    if ('problem' in decision) {
      result.problems.push({ path: id, message: decision.problem });
      continue;
    }
    if (value === null) delete result.details[path]?.[key];
    else (result.details[path] ??= {})[key] = value;
    if (decision.provenance) result.provenance[id] = decision.provenance;
    else delete result.provenance[id];
    if (!same(value, before) || decision.provenance !== previous) result.changed.push(id);
  }
  result.details = fullDetails(result.details);
  if (Buffer.byteLength(JSON.stringify(result.details)) > LIMITS.detailsBytes)
    refuse([
      { path: 'details', message: 'The details are too long together, please shorten some.' },
    ]);
  return result;
}
