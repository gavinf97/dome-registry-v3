import { ForbiddenException } from '@nestjs/common';
import { Request } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { sha256 } from '../common/signing';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
export const isSafeMethod = (method: string): boolean => SAFE.has(method.toUpperCase());

/** Derived from the cookie value, so the raw token is never stored. Another session gets another one. */
export const csrfTokenFor = (sessionKey: string, cookieValue: string): string =>
  createHmac('sha256', sessionKey).update(`csrf\n${cookieValue}`).digest('base64url');

/** True when the browser says this request started on our own site. */
export function isSameOrigin(req: Request, publicOrigin: string): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return false;
  const origin = req.headers.origin;
  if (origin !== undefined) return origin === publicOrigin;
  return site === 'same-origin';
}

/** The same question for a link, which carries no Origin header. */
export function isSameOriginNavigation(req: Request, publicOrigin: string): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined) return site === 'same-origin';
  return (req.headers.referer ?? '').startsWith(`${publicOrigin}/`);
}

export function assertCsrf(req: Request, publicOrigin: string, csrfHash: string): void {
  const token = req.headers['x-csrf-token'];
  const given = Buffer.from(sha256(typeof token === 'string' ? token : ''), 'hex');
  const matches = timingSafeEqual(given, Buffer.from(csrfHash, 'hex'));
  if (!matches || !isSameOrigin(req, publicOrigin))
    throw new ForbiddenException(
      'We could not check that this request came from the Registry. Nothing was changed. Reload the page and try again.',
    );
}
