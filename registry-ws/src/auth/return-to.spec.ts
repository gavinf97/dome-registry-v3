import { safeReturnTo } from './return-to';

describe('safeReturnTo', () => {
  it.each(['/', '/my/entries', '/entries?q=deep%20learning&skip=20', '/entries/abc#scores'])(
    'keeps %p',
    (path) => expect(safeReturnTo(path)).toBe(path),
  );

  it.each([
    '//evil.example.org',
    '///evil.example.org',
    '/\\evil.example.org',
    '\\\\evil.example.org',
    '/%5Cevil.example.org',
    '/%255Cevil.example.org',
    '/%2Fevil.example.org',
    '/%252Fevil.example.org',
    '/%25252Fevil.example.org',
    '/..//evil.example.org',
    '/a/../../evil',
    '/%2e%2e//evil.example.org',
    '/\t/evil.example.org',
    '/\n/evil.example.org',
    '/a%0d%0aSet-Cookie:x=1',
    '/a%00',
    '/a b',
    'https://evil.example.org',
    'javascript:alert(1)',
    'entries',
    ' /entries',
    '@evil.example.org',
    '/%',
    '/api/auth/link/orcid',
    '/API/auth/logout',
    '/%61pi/auth/link/orcid',
    '',
    undefined,
    null,
    42,
    ['/entries', '/entries'],
    { toString: () => '/entries' },
    `/${'a'.repeat(600)}`,
  ])('refuses %p', (raw) => {
    expect(safeReturnTo(raw)).toBe('/');
    expect(safeReturnTo(raw, '/account')).toBe('/account');
  });
});
