import { RunResult, RunResults, hasNotes } from './run-results';

const result = (over: Partial<RunResult> = {}): RunResult => ({
  filled: [], unsure: null, notMachineLearning: '', problems: [], kept: 0, noun: 'answer', ...over,
});

describe('the notes of a run', () => {
  it('are told once, and only for their own entry', () => {
    const results = new RunResults();
    results.put('a', result({ kept: 2 }));
    expect(results.take('b')).toBeNull();
    expect(results.take('a')?.kept).toBe(2);
    expect(results.take('a')).toBeNull();
  });

  it('keep what a first try filled in', () => {
    const results = new RunResults();
    results.put('a', result({ filled: ['Title'] }));
    results.put('a', result({ filled: ['Year'] }));
    expect(results.take('a')?.filled).toEqual(['Title', 'Year']);
  });

  it('are left out when there is nothing to say', () => {
    expect(hasNotes(result())).toBe(false);
    expect(hasNotes(result({ notMachineLearning: 'It is a review.' }))).toBe(true);
  });
});
