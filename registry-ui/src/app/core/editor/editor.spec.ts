import { CopilotEvent, WorkingCopy } from '../api/types';
import { answersToSave, applyEvent, newRun, questionState } from './draft-answers';
import { LocalEdit, buildPatch, fieldStatus, findConflicts, settle, unaccepted } from './editor-state';

function copy(over: Partial<WorkingCopy> = {}): WorkingCopy {
  return {
    id: 'e1',
    rev: 3,
    state: 'draft',
    publication: { title: 'T', authors: '', journal: '', year: '2026', doi: '', pmid: '', pmcid: '', tags: [] },
    content: {
      dataset: { availability: 'Yes.', provenance: '', redundancy: '', splits: '' },
      optimization: {},
      model: {},
      evaluation: {},
    },
    provenance: { 'dataset/availability': { source: 'copilot', accepted: false, quote: 'q' } },
    score: { version: 1, total: 1, max: 21, sections: {} },
    changeNote: '',
    journalSource: 'doi',
    duplicates: [],
    problems: [],
    can: {},
    messages: [],
    ...over,
  };
}

const edits = (entries: Record<string, LocalEdit>) => new Map(Object.entries(entries));

describe('buildPatch', () => {
  it('sends nothing when nothing changed', () => {
    expect(buildPatch(copy(), edits({ 'dataset/availability': { value: 'Yes.' } }), '')).toBeNull();
  });

  it('sends only the fields the person changed', () => {
    const patch = buildPatch(copy(), edits({ 'dataset/splits': { value: 'Five folds.' }, 'publication/doi': { value: '10.5555/x' } }));
    expect(patch).toEqual({
      rev: 3,
      publication: { doi: '10.5555/x' },
      answers: [{ path: 'dataset/splits', value: 'Five folds.', source: 'manual', accepted: true }],
    });
  });

  it('does not count an edit of a drafted answer as acceptance', () => {
    const patch = buildPatch(copy(), edits({ 'dataset/availability': { value: 'Yes, partly.' } }));
    expect(patch?.answers).toEqual([{ path: 'dataset/availability', value: 'Yes, partly.', source: 'copilot', accepted: false }]);
  });

  it('sends an acceptance on its own', () => {
    const patch = buildPatch(copy(), edits({ 'dataset/availability': { value: 'Yes.', accepted: true } }));
    expect(patch?.answers?.[0]).toMatchObject({ value: 'Yes.', accepted: true, source: 'copilot' });
  });

  it('treats a cleared draft as the person leaving it empty', () => {
    const patch = buildPatch(copy(), edits({ 'dataset/availability': { value: '' } }));
    expect(patch?.answers).toEqual([{ path: 'dataset/availability', value: '', source: 'manual', accepted: true }]);
  });
});

describe('settle', () => {
  it('keeps text typed while the save was on its way', () => {
    const before = edits({ 'dataset/splits': { value: 'Five' } });
    const sent = buildPatch(copy(), before)!;
    const during = edits({ 'dataset/splits': { value: 'Five folds' }, 'dataset/provenance': { value: 'New' } });
    expect([...settle(sent, during).keys()]).toEqual(['dataset/splits', 'dataset/provenance']);
    expect(settle(sent, before).size).toBe(0);
  });
});

describe('findConflicts', () => {
  const base = copy();

  it('asks only about fields that both people changed', () => {
    const latest = copy({ rev: 4, content: { ...base.content, dataset: { availability: 'No.', provenance: 'Theirs', redundancy: '', splits: '' } } });
    const mine = edits({ 'dataset/availability': { value: 'Mine' }, 'dataset/splits': { value: 'Mine too' } });
    expect(findConflicts(base, latest, mine)).toEqual([{ path: 'dataset/availability', mine: 'Mine', theirs: 'No.' }]);
  });

  it('is quiet when both wrote the same text', () => {
    const latest = copy({ rev: 4, content: { ...base.content, dataset: { ...base.content.dataset, splits: 'Same' } } });
    expect(findConflicts(base, latest, edits({ 'dataset/splits': { value: 'Same' } }))).toEqual([]);
  });
});

describe('unaccepted answers', () => {
  it('block sending until each is accepted or cleared', () => {
    expect(unaccepted(copy(), edits({}))).toEqual(['dataset/availability']);
    expect(unaccepted(copy(), edits({ 'dataset/availability': { value: 'Yes.', accepted: true } }))).toEqual([]);
    expect(unaccepted(copy(), edits({ 'dataset/availability': { value: ' ' } }))).toEqual([]);
  });

  it('leave hand-written answers alone', () => {
    expect(fieldStatus({ source: 'manual', accepted: true }, 'x', undefined)).toEqual({ drafted: false, accepted: true, empty: false });
  });
});

describe('a Copilot run', () => {
  const answer = (path: string, over: Partial<Extract<CopilotEvent, { type: 'answer' }>> = {}): CopilotEvent => ({
    type: 'answer', path, value: 'Drafted', quote: 'A sentence', page: 4, document: 0, quoteVerified: true, ...over,
  });
  const run = [
    { type: 'started', runId: 'r1', model: 'm', promptVersion: 'p', pages: 1, characters: 2 } as CopilotEvent,
    answer('dataset/availability'),
    answer('dataset/provenance', { quoteVerified: false }),
    answer('dataset/redundancy', { quote: null, page: null, quoteVerified: false }),
    { type: 'error', code: 'internal', message: 'One question was skipped.', fatal: false } as CopilotEvent,
  ].reduce(applyEvent, newRun());

  it('says how well each answer is supported', () => {
    expect(questionState(run, 'dataset/availability')).toBe('drafted');
    expect(questionState(run, 'dataset/provenance')).toBe('unverified');
    expect(questionState(run, 'dataset/redundancy')).toBe('missing');
    expect(questionState(run, 'dataset/splits')).toBe('waiting');
    expect(run.problems).toEqual(['One question was skipped.']);
    expect(run.failed).toBe('');
  });

  it('never replaces words a person wrote, and saves the rest as not accepted', () => {
    const mine = copy({
      content: { ...copy().content, dataset: { availability: 'Yes.', provenance: 'My words', redundancy: '', splits: '' } },
      provenance: { 'dataset/availability': { source: 'copilot', accepted: false }, 'dataset/provenance': { source: 'manual', accepted: true } },
    });
    const { answers, kept } = answersToSave(run, mine);
    expect(kept).toEqual(['dataset/provenance']);
    expect(answers.map((a) => a.path)).toEqual(['dataset/availability', 'dataset/redundancy']);
    expect(answers.every((a) => a.accepted === false && a.source === 'copilot' && a.runId === 'r1')).toBe(true);
  });

  it('keeps a drafted answer the author has accepted', () => {
    const accepted = copy({ provenance: { 'dataset/availability': { source: 'copilot', accepted: true } } });
    expect(answersToSave(run, accepted).kept).toEqual(['dataset/availability']);
  });

  it('ignores events it does not know', () => {
    expect(applyEvent(run, { type: 'later' } as unknown as CopilotEvent)).toBe(run);
  });
});
