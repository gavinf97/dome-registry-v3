import { DetailsSchema, KeptRun, WorkingCopy } from '../api/types';
import { asPatch, applyEvent, draftId, fromKept, missingDrafts, newRun } from '../editor/draft-answers';
import { LocalEdit, buildPatch, findConflicts, settle, unaccepted, unreadable } from '../editor/editor-state';
import { isWebAddress, parseDetail, setDetailsDefinition, withDetailsInPlace } from './details';
import { pathLabel } from './fields';

const schema: DetailsSchema = {
  version: '0.1.0',
  types: {
    yes_no: { values: ['yes', 'no', 'not_reported', 'not_applicable'] },
    integer: { minimum: 0, maximum: 1000 },
    text: { maxLength: 20 },
    text_list: { maxItems: 3, maxLength: 10 },
    url_list: { maxItems: 3, maxLength: 80, schemes: ['https', 'http'] },
    licence_list: { maxItems: 2, maxLength: 64 },
  },
  groups: [
    {
      path: 'dataset/availability',
      details: [
        { key: 'isPublic', type: 'yes_no', label: 'Data are public', help: '' },
        { key: 'links', type: 'url_list', label: 'Links to the data', help: '' },
      ],
    },
    { path: 'dataset/splits', details: [{ key: 'validationPoints', type: 'integer', label: 'Points', help: '' }] },
  ],
};

const LINKS = 'dataset/availability#links';
const PUBLIC = 'dataset/availability#isPublic';
const POINTS = 'dataset/splits#validationPoints';

const copy = (over: Partial<WorkingCopy> = {}): WorkingCopy =>
  ({
    rev: 3, publication: {}, changeNote: '', provenance: {}, details: {},
    content: { dataset: { availability: '', splits: '' }, optimization: {}, model: {}, evaluation: {} },
    ...over,
  }) as unknown as WorkingCopy;

const edits = (entries: Record<string, LocalEdit>) => new Map(Object.entries(entries));
const read = (type: Parameters<typeof parseDetail>[0], raw: string) => parseDetail(type, raw, schema.types);

beforeEach(() => setDetailsDefinition(schema));
afterEach(() => setDetailsDefinition(null));

describe('parseDetail', () => {
  it('reads each type, and an empty field as cleared', () => {
    expect(read('yes_no', 'not_reported').value).toBe('not_reported');
    expect(read('integer', ' 1 000 ').value).toBe(1000);
    expect(read('text', '  words ').value).toBe('words');
    expect(read('text_list', 'a\n\n b \na').value).toEqual(['a', 'b']);
    expect(read('licence_list', 'MIT').value).toEqual(['MIT']);
    expect(read('url_list', ' \n ').value).toBeNull();
  });

  it('names the line that is wrong', () => {
    expect(read('url_list', 'https://data.example.org/x\ndata.example.org').problems).toEqual([
      { line: 2, text: 'Enter a full web address that starts with https:// or http://.' },
    ]);
    expect(read('licence_list', 'CC BY').problems[0].line).toBe(1);
    expect(read('text_list', 'one\ntwo\nthree\nfour').problems).toEqual([{ text: 'Give up to 3 lines.' }]);
    expect(read('integer', '1.5').problems).toHaveLength(1);
    expect(read('integer', '1001').problems).toHaveLength(1);
  });

  it('takes no address that could run code or carry a password', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'https://user:pw@example.org', 'https://example', '//example.org', 'https:///x.org', 'https://exa‮mple.org', 'https:\\example.org'])
      expect(isWebAddress(bad)).toBe(false);
    expect(isWebAddress('https://example.org/a?b=c#d')).toBe(true);
  });
});

describe('details in the editor', () => {
  it('sends what is filled, changed or cleared, with its type', () => {
    const saved = copy({ details: { 'dataset/availability': { isPublic: 'yes' } } });
    const patch = buildPatch(saved, edits({ [PUBLIC]: { value: '' }, [POINTS]: { value: '40' }, [LINKS]: { value: 'https://example.org/' } }));
    expect(patch?.answers).toBeUndefined();
    expect(patch?.details).toEqual([
      { path: 'dataset/availability', key: 'isPublic', value: null, source: 'manual', accepted: true },
      { path: 'dataset/splits', key: 'validationPoints', value: 40, source: 'manual', accepted: true },
      { path: 'dataset/availability', key: 'links', value: ['https://example.org/'], source: 'manual', accepted: true },
    ]);
    expect(buildPatch(saved, edits({ [PUBLIC]: { value: 'yes' } }))).toBeNull();
  });

  it('holds back what cannot be read, and sends the rest', () => {
    const typed = edits({ [LINKS]: { value: 'example' }, [POINTS]: { value: '4' } });
    expect(buildPatch(copy(), typed)?.details?.map((d) => d.key)).toEqual(['validationPoints']);
    expect(unreadable(typed)).toEqual([LINKS]);
  });

  it('does not send a value again because the server writes it differently, and keeps the text in place', () => {
    const typed = edits({ [LINKS]: { value: 'https://example.org\n' } });
    const patch = buildPatch(copy(), typed)!;
    const saved = copy({ details: { 'dataset/availability': { links: ['https://example.org/'] } } });
    const left = settle(patch, saved, typed, typed);
    expect(left.get(LINKS)?.value).toBe('https://example.org\n');
    expect(buildPatch(saved, left)).toBeNull();
    expect(findConflicts(copy(), saved, left)).toEqual([]);
  });

  it('keeps what was typed while the save was on its way', () => {
    const before = edits({ [POINTS]: { value: '4' } });
    const now = edits({ [POINTS]: { value: '40' } });
    const saved = copy({ details: { 'dataset/splits': { validationPoints: 4 } } });
    expect(buildPatch(saved, settle(buildPatch(copy(), before)!, saved, now, before))?.details?.[0].value).toBe(40);
  });

  it('asks when somebody else changed the same detail', () => {
    const latest = copy({ details: { 'dataset/splits': { validationPoints: 9 } } });
    expect(findConflicts(copy(), latest, edits({ [POINTS]: { value: '4' } }))).toEqual([{ path: POINTS, mine: '4', theirs: '9' }]);
  });

  it('waits for drafted details to be accepted or cleared', () => {
    const drafted = copy({
      details: { 'dataset/splits': { validationPoints: 9 } },
      provenance: { [POINTS]: { source: 'copilot', accepted: false } },
    });
    expect(unaccepted(drafted, new Map())).toEqual([POINTS]);
    expect(unaccepted(drafted, edits({ [POINTS]: { value: '9', accepted: true } }))).toEqual([]);
    expect(unaccepted(drafted, edits({ [POINTS]: { value: '' } }))).toEqual([]);
    expect(buildPatch(drafted, edits({ [POINTS]: { value: '9', accepted: true } }))?.details).toEqual([
      { path: 'dataset/splits', key: 'validationPoints', value: 9, source: 'copilot', accepted: true },
    ]);
  });

  it('are listed under their answer and named with it', () => {
    const row = (path: string) => ({ path });
    expect(withDetailsInPlace([row('dataset/availability'), row('dataset/splits'), row(LINKS)]).map((r) => r.path)).toEqual([
      'dataset/availability', LINKS, 'dataset/splits',
    ]);
    expect(pathLabel(LINKS)).toBe('Data availability, links to the data');
  });
});

describe('a run that drafts details', () => {
  const links = {
    path: 'dataset/availability', key: 'links', value: ['https://example.org/'], quote: 'At example.org', page: 2, document: 0, quoteVerified: true, proof: 'p1',
  };
  const kept: KeptRun = { runId: 'r2', state: 'done', model: 'm', startedAt: '2026-11-30T10:00:00Z', task: 'details', details: [links] };

  it('counts progress from the events, because unreported details are left out', () => {
    const run = [
      { type: 'detail' as const, ...links },
      { type: 'progress' as const, done: 12, total: 61 },
    ].reduce(applyEvent, newRun('details'));
    expect([run.drafts.size, run.done, run.total]).toEqual([1, 12, 61]);
  });

  it('is offered for empty details only, with value and proof unchanged', () => {
    const offer = missingDrafts(kept, copy(), new Set());
    expect(asPatch(offer)).toEqual({
      details: [{ path: 'dataset/availability', key: 'links', value: ['https://example.org/'], quote: 'At example.org', page: 2, proof: 'p1', source: 'copilot', accepted: false, runId: 'r2' }],
    });
    expect(missingDrafts(kept, copy({ details: { 'dataset/availability': { links: ['https://mine.example.org/'] } } }), new Set())).toEqual([]);
    expect(missingDrafts(kept, copy(), new Set([LINKS]))).toEqual([]);
    expect(fromKept(kept).task).toBe('details');
    expect(draftId(links)).toBe(LINKS);
  });
});
