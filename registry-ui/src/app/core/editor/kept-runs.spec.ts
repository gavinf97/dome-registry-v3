import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { CopilotApi } from '../api/copilot.api';
import { Answer, KeptAnswer, KeptRun, WorkingCopy } from '../api/types';
import { applyEvent, draftsToSave, fromKept, missingDrafts, newRun } from './draft-answers';
import { RunMemory } from './run-memory';
import { REFRESH_MS, RunWatch } from './run-watch';

const answer = (path: string, value = `Drafted ${path}`): KeptAnswer => ({
  path, value, quote: null, page: null, document: 0, quoteVerified: false, proof: `proof ${path}`,
});

const kept = (over: Partial<KeptRun> = {}): KeptRun => ({
  runId: 'r1', task: 'answers', state: 'done', model: 'm', startedAt: '2026-11-30T10:00:00Z',
  answers: [answer('dataset/availability'), answer('dataset/provenance'), answer('dataset/splits')],
  ...over,
});

const copy = (dataset: Record<string, string> = {}, provenance: Record<string, Answer> = {}): WorkingCopy =>
  ({
    publication: {}, provenance,
    content: { dataset: { availability: '', provenance: '', redundancy: '', splits: '', ...dataset }, optimization: {}, model: {}, evaluation: {} },
  }) as unknown as WorkingCopy;

const paths = (list: { path: string }[]) => list.map((a) => a.path);

describe('answers kept from a run', () => {
  it('are offered for empty fields only, unchanged and not accepted', () => {
    const offer = missingDrafts(kept(), copy({ provenance: 'My words' }, { 'dataset/provenance': { source: 'manual', accepted: true } }), new Set());
    expect(paths(offer)).toEqual(['dataset/availability', 'dataset/splits']);
    expect(offer[0]).toEqual({
      path: 'dataset/availability', value: 'Drafted dataset/availability', source: 'copilot', accepted: false, runId: 'r1',
      proof: 'proof dataset/availability',
    });
  });

  it('are not offered again after the person cleared them', () => {
    expect(paths(missingDrafts(kept(), copy(), new Set(['dataset/splits'])))).toEqual(['dataset/availability', 'dataset/provenance']);
  });

  it('never replace a draft that a person has edited', () => {
    const edited = copy({ splits: 'Edited' }, { 'dataset/splits': { source: 'copilot', accepted: false, edited: true } });
    const { drafts, kept: left } = draftsToSave(fromKept(kept()), edited);
    expect(paths(drafts)).not.toContain('dataset/splits');
    expect(left).toEqual(['dataset/splits']);
  });

  it('replace an untouched draft from an earlier run while a new one goes on', () => {
    const older = copy({ splits: 'Older draft' }, { 'dataset/splits': { source: 'copilot', accepted: false } });
    expect(paths(draftsToSave(fromKept(kept({ state: 'running' })), older).drafts)).toContain('dataset/splits');
  });

  it('leave out an answer that the entry holds already', () => {
    const same = copy({ splits: 'Drafted dataset/splits' }, { 'dataset/splits': { source: 'copilot', accepted: false } });
    const { drafts, kept: left } = draftsToSave(fromKept(kept()), same);
    expect(paths(drafts)).not.toContain('dataset/splits');
    expect(left).toEqual([]);
  });
});

describe('RunMemory', () => {
  beforeEach(() => localStorage.clear());

  it('notes what the entry holds, and keeps it for the next visit without any text', () => {
    const memory = TestBed.inject(RunMemory);
    memory.note(kept(), copy({ splits: ' Drafted dataset/splits' }, { 'dataset/splits': { source: 'copilot', accepted: false } }));
    expect([...memory.handled('r1')]).toEqual(['dataset/splits']);
    expect(localStorage.getItem('registry-copilot-seen')).toBe('{"r1":["dataset/splits"]}');
    TestBed.resetTestingModule();
    expect([...TestBed.inject(RunMemory).handled('r1')]).toEqual(['dataset/splits']);
  });

  it('does not take text a person wrote for a drafted answer', () => {
    const memory = TestBed.inject(RunMemory);
    memory.note(kept(), copy({ splits: 'My words' }, { 'dataset/splits': { source: 'manual', accepted: true } }));
    expect(memory.handled('r1').size).toBe(0);
  });

  it('forgets the oldest run after twenty', () => {
    const memory = TestBed.inject(RunMemory);
    for (let i = 0; i < 25; i++) memory.remember(`r${i}`, ['dataset/splits']);
    expect(memory.handled('r0').size).toBe(0);
    expect(memory.handled('r24').size).toBe(1);
  });

  it('reads damaged storage as empty', () => {
    localStorage.setItem('registry-copilot-seen', '{"r1": 4, "r2": ["dataset/splits"');
    expect(TestBed.inject(RunMemory).handled('r1').size).toBe(0);
  });
});

describe('RunWatch', () => {
  const latest = vi.fn();
  let watch: RunWatch;
  let visible: DocumentVisibilityState = 'visible';

  beforeEach(() => {
    vi.useFakeTimers();
    latest.mockReset();
    visible = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
    TestBed.configureTestingModule({ providers: [RunWatch, { provide: CopilotApi, useValue: { latest } }] });
    watch = TestBed.inject(RunWatch);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks again while a run goes on and stops when it ends', async () => {
    latest.mockReturnValueOnce(of({ run: kept({ state: 'running', answers: [] }) }));
    latest.mockReturnValue(of({ run: kept() }));
    await watch.start('e1');
    expect(latest).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(watch.run()?.state).toBe('done');
    await vi.advanceTimersByTimeAsync(REFRESH_MS * 3);
    expect(latest).toHaveBeenCalledTimes(2);
  });

  it('rests while the tab is hidden and asks at once when it is shown', async () => {
    latest.mockReturnValue(of({ run: kept({ state: 'running' }) }));
    await watch.start('e1');
    visible = 'hidden';
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    const before = latest.mock.calls.length;
    await vi.advanceTimersByTimeAsync(REFRESH_MS * 5);
    expect(latest).toHaveBeenCalledTimes(before);
    visible = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(1);
    expect(latest).toHaveBeenCalledTimes(before + 1);
  });

  it('keeps the last answer when one request fails', async () => {
    latest.mockReturnValueOnce(of({ run: kept({ state: 'running' }) }));
    latest.mockReturnValueOnce(throwError(() => new Error('offline')));
    latest.mockReturnValue(of({ run: kept() }));
    await watch.start('e1');
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(watch.run()?.state).toBe('running');
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(watch.run()?.state).toBe('done');
  });

  it('does not show a late answer for another entry', async () => {
    const slow = new Subject<{ run: KeptRun | null }>();
    latest.mockReturnValueOnce(slow);
    latest.mockReturnValue(of({ run: null }));
    const first = watch.start('e1');
    await watch.start('e2');
    slow.next({ run: kept() });
    slow.complete();
    await first;
    expect(watch.run()).toBeNull();
  });
});

describe('notes of a run', () => {
  const warn = (page: number | null, document = 0) =>
    ({ type: 'warning', code: 'ai_instructions', message: 'Odd text.', document, page }) as const;

  it('say each thing once, with its pages', () => {
    const run = [warn(9), warn(2), warn(2), warn(null), warn(5, 1)].reduce(applyEvent, newRun());
    expect(run.warnings).toEqual([{ text: 'Odd text.', pages: [2, 9] }]);
  });

  it('keep what the final check found, also when a run is read back', () => {
    const review = { kind: 'missed', paths: ['dataset/splits'], reason: 'x', changed: true } as const;
    const found = { ...review, paths: [...review.paths] };
    expect(applyEvent(newRun(), { type: 'review', ...found }).reviews).toEqual([found]);
    expect(fromKept(kept({ reviews: [found], warnings: [{ text: 'a', pages: [] }] }))).toMatchObject({
      reviews: [found], warnings: [{ text: 'a', pages: [] }],
    });
  });

  it('keep the prompts the run used, when it starts and when it is read back', () => {
    const started = { type: 'started', runId: 'r1', model: 'm', promptVersion: 'small@1.0.0', pages: 1, characters: 2 } as const;
    expect(applyEvent(newRun(), started).promptVersion).toBe('small@1.0.0');
    expect(fromKept(kept({ promptVersion: 'large@1.0.0' })).promptVersion).toBe('large@1.0.0');
    expect(fromKept(kept()).promptVersion).toBe('');
  });
});
