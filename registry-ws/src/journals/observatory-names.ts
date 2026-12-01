import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ASSET_DIR } from './journal-list';

interface Lock {
  version: string;
  observatoryNames: { file: string; sha256: string; names: number };
}

/** The exact name of each journal in DOME Observatory, by id. Checked against the lock file. */
export function readObservatoryNames(dir = ASSET_DIR): ReadonlyMap<string, string> {
  const lock = JSON.parse(readFileSync(join(dir, 'journals.lock.json'), 'utf8')) as Lock;
  const { file, sha256, names } = lock.observatoryNames;
  if (!/^observatory-names\.v\d{4}-\d{2}-\d{2}\.json$/.test(basename(file)))
    throw new Error('The journal lock file names an unexpected file');
  const data = readFileSync(join(dir, basename(file)));
  if (createHash('sha256').update(data).digest('hex') !== sha256)
    throw new Error('The Observatory names do not match their lock file');
  const parsed = JSON.parse(data.toString('utf8')) as {
    format?: unknown;
    version?: unknown;
    names?: Record<string, string>;
  };
  const found = new Map(Object.entries(parsed.names ?? {}));
  if (parsed.format !== 1 || parsed.version !== lock.version || found.size !== names)
    throw new Error('The Observatory names have an unknown format or are incomplete');
  return found;
}
