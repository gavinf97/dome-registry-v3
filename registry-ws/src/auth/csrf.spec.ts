import { Request } from 'express';
import { sha256 } from '../common/signing';
import { assertCsrf, csrfTokenFor, isSameOriginNavigation, isSafeMethod } from './csrf';

const ORIGIN = 'https://registry.example.org';
const KEY = 's'.repeat(64);
const token = csrfTokenFor(KEY, 'cookie-a');
const hash = sha256(token);
const req = (headers: Record<string, string>): Request => ({ headers }) as unknown as Request;
const check = (headers: Record<string, string>) => () => assertCsrf(req(headers), ORIGIN, hash);

describe('csrf', () => {
  it('accepts the token of this session from our own site', () => {
    expect(check({ 'x-csrf-token': token, origin: ORIGIN })).not.toThrow();
    expect(check({ 'x-csrf-token': token, 'sec-fetch-site': 'same-origin' })).not.toThrow();
  });

  it.each([
    ['no token', { origin: ORIGIN }],
    ['a wrong token', { 'x-csrf-token': 'x', origin: ORIGIN }],
    ['another session', { 'x-csrf-token': csrfTokenFor(KEY, 'cookie-b'), origin: ORIGIN }],
    ['another site', { 'x-csrf-token': token, origin: 'https://evil.example.org' }],
    ['a null origin', { 'x-csrf-token': token, origin: 'null' }],
    ['a look-alike', { 'x-csrf-token': token, origin: `${ORIGIN}.evil.example.org` }],
    ['a sibling host', { 'x-csrf-token': token, origin: ORIGIN, 'sec-fetch-site': 'same-site' }],
    ['no origin at all', { 'x-csrf-token': token }],
  ])('refuses %s', (_, headers) => {
    expect(check(headers as Record<string, string>)).toThrow('Nothing was changed');
  });

  it('knows a link from our own pages', () => {
    const at = (h: Record<string, string>) => isSameOriginNavigation(req(h), ORIGIN);
    expect(at({ 'sec-fetch-site': 'same-origin' })).toBe(true);
    expect(at({ referer: `${ORIGIN}/account` })).toBe(true);
    expect(at({ 'sec-fetch-site': 'cross-site', referer: `${ORIGIN}/account` })).toBe(false);
    expect(at({ 'sec-fetch-site': 'none' })).toBe(false);
    expect(at({ referer: `${ORIGIN}.evil.example.org/` })).toBe(false);
    expect(at({})).toBe(false);
  });

  it('treats unknown methods as writes', () => {
    expect(['GET', 'head', 'OPTIONS'].every(isSafeMethod)).toBe(true);
    expect(['POST', 'PUT', 'PATCH', 'DELETE', 'PROPFIND'].some(isSafeMethod)).toBe(false);
  });
});
