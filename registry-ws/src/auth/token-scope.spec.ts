import { tokenMayCall } from './token-scope';

describe('API token scope', () => {
  it.each([
    ['GET', '/api/entries?q=x'],
    ['GET', '/api/entries/abc123/working'],
    ['GET', '/api/entries/abc123/versions/2'],
    ['GET', '/api/my/entries?state=draft'],
    ['POST', '/api/resolve'],
    ['POST', '/api/entries'],
    ['PATCH', '/api/entries/abc123/working'],
  ])('allows %s %s', (method, url) => expect(tokenMayCall(method, url)).toBe(true));

  it.each([
    ['POST', '/api/entries/abc123/submit'],
    ['POST', '/api/entries/abc123/unsubmit'],
    ['DELETE', '/api/entries/abc123/working'],
    ['POST', '/api/entries/abc123/withdrawal-request'],
    ['GET', '/api/account/export'],
    ['GET', '/api/account/tokens'],
    ['POST', '/api/account/tokens'],
    ['DELETE', '/api/account'],
    ['GET', '/api/auth/me'],
    ['GET', '/api/auth/link/orcid'],
    ['GET', '/api/queue'],
    ['GET', '/api/reviewing/abc123'],
    ['GET', '/api/admin/accounts'],
    ['POST', '/api/copilot/runs'],
    ['POST', '/api/journal-requests'],
    ['PATCH', '/api/entries/abc%2Fworking'],
    ['PATCH', '/api/entries/../admin/working'],
    ['GET', '/api/admin/accounts?x=/api/entries'],
  ])('refuses %s %s', (method, url) => expect(tokenMayCall(method, url)).toBe(false));
});
