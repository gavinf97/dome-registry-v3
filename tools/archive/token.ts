import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { readPrivateFile } from '../clone/uri-file';
import { SafeError, SANDBOX_TOKEN_FILE, TOKEN_FILE } from './names';
import type { Site } from './zenodo';

/** Reads the token from its mode 600 file. The path and the content are never printed. */
export function readToken(site: Site, path?: string): string {
  const file = resolve(path ?? (site.kind === 'live' ? TOKEN_FILE : SANDBOX_TOKEN_FILE));
  const real = (p: string) => (existsSync(p) ? realpathSync(p) : p);
  if (site.kind === 'sandbox' && real(file) === real(TOKEN_FILE))
    throw new SafeError('The token of zenodo.org may not be sent to the sandbox.');
  const token = readPrivateFile(file, 'Zenodo token').trim();
  if (!/^[A-Za-z0-9._-]{20,400}$/.test(token))
    throw new SafeError('The Zenodo token file does not hold one token and nothing else.');
  return token;
}
