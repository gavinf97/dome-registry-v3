import { CookieOptions, Request, Response } from 'express';
import { AppConfig } from '../config/configuration';

/** Browsers accept a `__Host-` cookie only over https, for this exact host and for every path. */
const name = (config: AppConfig, base: string): string =>
  config.production ? `__Host-${base}` : base;
export const sessionCookieName = (config: AppConfig): string => name(config, 'registry_session');
export const loginCookieName = (config: AppConfig): string => name(config, 'registry_login');

const options = (config: AppConfig): CookieOptions => ({
  httpOnly: true,
  secure: config.production,
  sameSite: 'lax',
  path: '/',
});

export function readCookie(req: Request, cookie: string): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[cookie];
  return typeof value === 'string' ? value : undefined;
}

export function setCookie(
  res: Response,
  config: AppConfig,
  cookie: string,
  value: string,
  maxAgeMs: number,
): void {
  res.cookie(cookie, value, { ...options(config), maxAge: maxAgeMs });
}

export function clearCookie(res: Response, config: AppConfig, cookie: string): void {
  res.clearCookie(cookie, options(config));
}
