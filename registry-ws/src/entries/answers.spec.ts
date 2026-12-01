import { Types } from 'mongoose';
import type { AnswerProvenance } from '../models';
import { proveAnswer } from '../common/copilot-proof';
import { emptyContent } from '../scoring/fields';
import { applyAnswers } from './answers';
import type { ChangeContext } from './draft-rules';
import type { AnswerInputDto } from './dto/inputs';

const KEY = 'k'.repeat(64);
const me = new Types.ObjectId();
const now = new Date('2026-01-01T00:00:00Z');
const runA = { _id: new Types.ObjectId(), model: 'm', promptVersion: 'p' };
const runB = { _id: new Types.ObjectId(), model: 'm2', promptVersion: 'p2' };
const runs = new Map([runA, runB].map((r) => [String(r._id), r]));
const accepted = { acceptedBy: me, acceptedAt: now };
const draftOf = (run: typeof runA): AnswerProvenance => ({
  source: 'copilot',
  runId: run._id,
  model: run.model,
  promptVersion: run.promptVersion,
});

const PATH = 'dataset/splits';

function apply(
  before: string,
  previous: AnswerProvenance | undefined,
  answer: Omit<AnswerInputDto, 'path'>,
  editor: ChangeContext['editor'] = 'owner',
) {
  const content = emptyContent();
  content.dataset.splits = before;
  const result = applyAnswers(
    { content, provenance: previous ? { [PATH]: previous } : {} },
    [{ path: PATH, ...answer }],
    { actorId: me, editor, runs, now, proofKey: KEY },
  );
  return {
    value: result.content.dataset.splits,
    provenance: result.provenance[PATH],
    changed: result.changed.length > 0,
    problem: result.problems[0]?.message,
  };
}

describe('answers from an owner', () => {
  it('records typed text as manual', () => {
    expect(apply('', undefined, { value: ' Five\r\nfolds ' })).toMatchObject({
      value: 'Five\nfolds',
      provenance: { source: 'manual', ...accepted },
      changed: true,
    });
  });

  it('records a Copilot draft with its run and evidence, and does not accept it', () => {
    const answer = { value: 'Five', source: 'copilot' as const, runId: String(runA._id) };
    const sent = { runId: answer.runId, path: PATH, value: 'Five', quote: 'five folds', page: 2 };
    const proof = proveAnswer(KEY, sent, true);
    const evidence = { quote: 'five folds', page: 2, proof };
    expect(apply('', undefined, { ...answer, ...evidence }).provenance).toEqual({
      ...draftOf(runA),
      quote: 'five folds',
      page: 2,
      quoteVerified: true,
    });
    for (const change of [
      { value: 'Ten' },
      { quote: 'ten folds' },
      { page: 3 },
      { proof: undefined },
      { proof: proof.replace('v.', 'u.') },
      { runId: String(runB._id) },
    ]) {
      const changed = apply('', undefined, { ...answer, ...evidence, ...change }).provenance!;
      expect(changed).toMatchObject({ source: 'copilot', edited: true });
      expect(changed.quote).toBeUndefined();
      expect(changed.quoteVerified).toBeUndefined();
    }
    expect(apply('', undefined, { ...answer, accepted: true }).provenance).toMatchObject(accepted);
  });

  it.each([undefined, 'ffffffffffffffffffffffff'])(
    'refuses a Copilot draft with run %p',
    (runId) => {
      const result = apply('', undefined, { value: 'x', source: 'copilot', runId });
      expect(result).toMatchObject({ value: '', changed: false });
      expect(result.problem).toContain('Copilot runs');
    },
  );

  it('accepts and takes back acceptance without changing the text', () => {
    const yes = apply('Five', draftOf(runA), { value: 'Five', accepted: true });
    expect(yes).toMatchObject({ provenance: { source: 'copilot', ...accepted }, changed: true });
    const no = apply('Five', yes.provenance, { value: 'Five', accepted: false });
    expect(no.provenance).toEqual(draftOf(runA));
    expect(apply('Five', draftOf(runA), { value: 'Five', accepted: false }).changed).toBe(false);
    expect(apply('Five', draftOf(runA), { value: 'Five' }).changed).toBe(false);
  });

  it('cannot turn a draft into manual text by sending it again', () => {
    const result = apply('Five', draftOf(runA), { value: 'Five', source: 'manual' });
    expect(result).toMatchObject({ provenance: { source: 'copilot' }, changed: false });
  });

  it('keeps the origin of a draft that a person edits', () => {
    expect(apply('Five', draftOf(runA), { value: 'Five folds' }).provenance).toEqual({
      ...draftOf(runA),
      edited: true,
      ...accepted,
    });
  });

  it('does not accept a draft that changes within its own run', () => {
    const before = { ...draftOf(runA), ...accepted };
    const answer = { value: 'Five folds', source: 'copilot' as const, runId: String(runA._id) };
    expect(apply('Five', before, answer).provenance).toEqual({ ...draftOf(runA), edited: true });
  });

  it('replaces a draft with one from another run', () => {
    const sent = { runId: String(runB._id), path: PATH, value: 'Ten', quote: null, page: null };
    const answer = {
      value: 'Ten',
      source: 'copilot' as const,
      runId: sent.runId,
      proof: proveAnswer(KEY, sent, false),
    };
    expect(apply('Five', { ...draftOf(runA), ...accepted }, answer).provenance).toEqual(
      draftOf(runB),
    );
  });

  it('clears an answer and its origin', () => {
    expect(apply('Five', draftOf(runA), { value: '  ' })).toMatchObject({
      value: '',
      provenance: undefined,
      changed: true,
    });
  });

  it('records an agent draft pasted on the website as a draft', () => {
    const answer = { value: 'Five', source: 'agent_skill' as const };
    expect(apply('', undefined, answer).provenance).toEqual({ source: 'agent_skill' });
  });

  it('leaves an imported answer alone when the text is the same', () => {
    const before: AnswerProvenance = { source: 'v1_import' };
    expect(apply('Five', before, { value: 'Five', accepted: true })).toMatchObject({
      provenance: before,
      changed: false,
    });
    expect(apply('Five', before, { value: 'Ten' }).provenance?.source).toBe('manual');
  });
});

describe('answers from a curator', () => {
  it('are marked as the curator and accepted', () => {
    expect(apply('Five', undefined, { value: 'Ten' }, 'curator').provenance).toEqual({
      source: 'curator',
      ...accepted,
    });
    expect(
      apply('Five', draftOf(runA), { value: 'Five', accepted: true }, 'curator').provenance,
    ).toEqual({ ...draftOf(runA), ...accepted });
    expect(apply('Five', undefined, { value: 'Five' }, 'curator').changed).toBe(false);
  });

  it('cannot hide that an answer began as a draft', () => {
    expect(apply('Five', draftOf(runA), { value: 'Ten' }, 'curator').provenance).toEqual({
      ...draftOf(runA),
      edited: true,
      ...accepted,
    });
  });
});

describe('answers from a token', () => {
  it('are always unaccepted agent drafts', () => {
    const answer = { value: 'Five', source: 'manual' as const, accepted: true, quote: 'five' };
    expect(apply('', undefined, answer, 'token').provenance).toEqual({
      source: 'agent_skill',
      quote: 'five',
    });
  });

  it('may replace or clear their own draft', () => {
    const before: AnswerProvenance = { source: 'agent_skill' };
    expect(apply('Five', before, { value: 'Ten' }, 'token').value).toBe('Ten');
    expect(apply('Five', before, { value: '' }, 'token').provenance).toBeUndefined();
  });

  it.each([
    ['manual text', { source: 'manual', ...accepted }],
    ['an accepted draft', { source: 'agent_skill', ...accepted }],
    ['an import', { source: 'v1_import' }],
    ['text of unknown origin', undefined],
  ] as [string, AnswerProvenance | undefined][])('may not replace %s', (_, before) => {
    for (const value of ['Ten', ''])
      expect(apply('Five', before, { value }, 'token')).toMatchObject({
        value: 'Five',
        provenance: before,
        changed: false,
        problem: expect.stringContaining('A person') as unknown,
      });
  });

  it('cannot accept', () => {
    const before: AnswerProvenance = { source: 'agent_skill' };
    const result = apply('Five', before, { value: 'Five', accepted: true }, 'token');
    expect(result).toMatchObject({ provenance: before, changed: false });
  });
});

it('touches named answers only and leaves its input alone', () => {
  const content = emptyContent();
  content.model.output = 'Classes';
  const current = { content, provenance: { 'model/output': { source: 'manual' as const } } };
  const frozen = structuredClone(current);
  const result = applyAnswers(current, [{ path: PATH, value: 'Five' }], {
    actorId: me,
    editor: 'owner',
    runs,
    now,
    proofKey: KEY,
  });
  expect(result.changed).toEqual([PATH]);
  expect(result.content.model.output).toBe('Classes');
  expect(current).toEqual(frozen);
});
