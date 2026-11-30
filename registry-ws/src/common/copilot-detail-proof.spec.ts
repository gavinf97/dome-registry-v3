import { checkDetail, DraftedDetail, proveAnswer, proveDetail } from './copilot-proof';

const KEY = 'k'.repeat(64);
const detail: DraftedDetail = {
  runId: 'r1',
  path: 'optimization/features',
  key: 'count',
  value: 66,
  quote: 'We used 66 features.',
  page: 3,
};

describe('detail proof', () => {
  it.each([true, false])('accepts its own proof and returns the quote check: %p', (verified) => {
    expect(checkDetail(KEY, detail, proveDetail(KEY, detail, verified))).toEqual({
      quoteVerified: verified,
    });
  });

  it.each<Partial<DraftedDetail>>([
    { value: 67 },
    { value: '66' },
    { value: ['66'] },
    { path: 'optimization/parameters' },
    { key: 'selected' },
    { runId: 'r2' },
    { quote: 'Something else' },
    { quote: null },
    { page: 4 },
  ])('refuses any change: %j', (change) => {
    const proof = proveDetail(KEY, detail, true);
    expect(checkDetail(KEY, { ...detail, ...change }, proof)).toBeNull();
  });

  it('refuses a flipped quote check, another key, an answer proof and nonsense', () => {
    const proof = proveDetail(KEY, detail, false);
    expect(checkDetail(KEY, detail, proof.replace('u.', 'v.'))).toBeNull();
    expect(checkDetail('x'.repeat(64), detail, proof)).toBeNull();
    const { runId, path, quote, page } = detail;
    const answer = proveAnswer(KEY, { runId, path, value: '66', quote, page }, false);
    expect(checkDetail(KEY, { ...detail, value: '66' }, answer)).toBeNull();
    for (const bad of [undefined, '', 'v.', 'v.zz'])
      expect(checkDetail(KEY, detail, bad)).toBeNull();
  });

  it('keeps the order of a list', () => {
    const list = { ...detail, value: ['a', 'b'] };
    const proof = proveDetail(KEY, list, true);
    expect(checkDetail(KEY, { ...list, value: ['b', 'a'] }, proof)).toBeNull();
  });
});
