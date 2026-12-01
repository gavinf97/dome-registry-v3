import { resolve } from 'node:path';
import { REPORTS } from '../clone/report';
import { SafeError } from '../clone/names';

export { SafeError };

/** The Zenodo record of the Registry. The token can also write other records of the same person. */
export const CONCEPT = '18301460';
export const SCHEMA_VERSION = '1.0.0';
export const LICENCE = 'cc-by-4.0';

/** Git ignores this folder. */
export const ARCHIVE_REPORTS = resolve(REPORTS, 'archive');
export const SITE_FILE = resolve(__dirname, '../../registry-ui/public/archive.json');
export const TOKEN_FILE = resolve(__dirname, '../../secrets/zenodo_token');
export const SANDBOX_TOKEN_FILE = resolve(__dirname, '../../secrets/zenodo_sandbox_token');

export const EXIT = { ok: 0, refused: 1, usage: 2, later: 3, interrupted: 130 } as const;

export type Print = (line: string) => void;

/** Text from another server, made safe for a terminal. */
export const plain = (text: unknown, max = 200): string =>
  (typeof text === 'string' ? text : '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim()
    .slice(0, max);

/** Only a message written here is printed. A system error is cut down to its name and code. */
export function describe(err: unknown): string {
  if (err instanceof SafeError) return err.message;
  if (!(err instanceof Error)) return 'Unknown failure.';
  const { code } = err as { code?: unknown };
  const name = /^[A-Za-z]{1,60}$/.test(err.name) ? err.name : 'Error';
  return typeof code === 'string' && /^[A-Z_0-9]{1,40}$/.test(code)
    ? `Failed: ${name}, code ${code}.`
    : `Failed: ${name}.`;
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
