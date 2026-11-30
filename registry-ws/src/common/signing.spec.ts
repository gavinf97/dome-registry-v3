import { canonicalJson, sign, verify } from './signing';

const KEY = 'k'.repeat(64);

describe('signing', () => {
  it('ignores key order and undefined values', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: undefined }] })).toBe('{"a":[{"d":2}],"b":1}');
  });

  it('accepts its own signature and refuses any change', () => {
    const data = { account: 'a1', journal: '101596872', role: 'curator' };
    const mac = sign(KEY, 'grant', data);
    expect(verify(KEY, 'grant', data, mac)).toBe(true);
    expect(verify(KEY, 'grant', { ...data, journal: 'other' }, mac)).toBe(false);
    expect(verify(KEY, 'session', data, mac)).toBe(false);
    expect(verify('x'.repeat(64), 'grant', data, mac)).toBe(false);
  });

  it.each([undefined, null, '', 'zz', { $ne: null }])('refuses the signature %p', (mac) => {
    expect(verify(KEY, 'grant', {}, mac)).toBe(false);
  });
});
