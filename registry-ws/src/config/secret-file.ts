import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Reads one secret from a file. A missing or empty file means "not configured". */
export function readSecret(dir: string, name: string): string | undefined {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error('Invalid secret name');
  try {
    const value = readFileSync(join(dir, name), 'utf8').trim();
    return value === '' ? undefined : value;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error(`Secret ${name} could not be read`, { cause: err });
  }
}

export function requireSecret(dir: string, name: string, minLength = 32): string {
  const value = readSecret(dir, name);
  if (!value || value.length < minLength)
    throw new Error(`Secret ${name} is missing or shorter than ${minLength} characters`);
  return value;
}
