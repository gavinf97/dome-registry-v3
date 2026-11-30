import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Journal } from '../models';
import { journalKey } from './journal-key';

/** registry-ws/assets/journals, from src/journals and from dist/journals. */
export const ASSET_DIR = join(__dirname, '../../assets/journals');

export type ListRow = Pick<
  Journal,
  '_id' | 'name' | 'abbreviation' | 'issns' | 'aliases' | 'keys' | 'kind'
> & { inObservatory: boolean; nlmIds: string[] };

export interface JournalList {
  version: string;
  rows: ListRow[];
}

interface Lock {
  version: string;
  file: string;
  sha256: string;
  keysSha256: string;
  counts: { records: number };
}

const COLUMNS = 'id,name,abbreviation,issns,aliases,kind,inObservatory,nlmIds';

const text = (value: unknown): value is string => typeof value === 'string';
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);

function toRow(raw: unknown): ListRow {
  if (!Array.isArray(raw)) throw new Error('The journal list holds a row of the wrong form');
  const [id, name, abbreviation, issns, aliases, kind, observatory, nlmIds = []] = raw as unknown[];
  if (!text(id) || !text(name) || !text(abbreviation) || !texts(issns) || !texts(aliases))
    throw new Error('The journal list holds a row of the wrong form');
  if (!/^([0-9A-Z]{4,20}|server:[a-z-]+)$/.test(id) || !name || !texts(nlmIds))
    throw new Error('The journal list holds a row with a bad id or name');
  if (kind !== 'journal' && kind !== 'preprint')
    throw new Error('The journal list holds a row of an unknown kind');
  const keys = new Set([name, abbreviation, ...aliases].map(journalKey).filter(Boolean));
  return {
    _id: id,
    name,
    ...(abbreviation ? { abbreviation } : {}),
    issns,
    aliases,
    keys: [...keys].sort(),
    kind,
    inObservatory: observatory === 1,
    nlmIds,
  };
}

/** Reads the built list and checks it against the lock file. */
export function readJournalList(dir = ASSET_DIR): JournalList {
  const lock = JSON.parse(readFileSync(join(dir, 'journals.lock.json'), 'utf8')) as Lock;
  if (!/^journals\.v\d{4}-\d{2}-\d{2}\.json$/.test(basename(lock.file)))
    throw new Error('The journal lock file names an unexpected file');
  const data = readFileSync(join(dir, basename(lock.file)));
  if (createHash('sha256').update(data).digest('hex') !== lock.sha256)
    throw new Error('The journal list does not match its lock file');
  const parsed = JSON.parse(data.toString('utf8')) as {
    format?: unknown;
    version?: unknown;
    columns?: unknown;
    rows?: unknown;
  };
  if (parsed.format !== 1 || parsed.version !== lock.version)
    throw new Error('The journal list has an unknown format or version');
  if (String(parsed.columns) !== COLUMNS || !Array.isArray(parsed.rows))
    throw new Error('The journal list has unexpected columns');
  const rows = parsed.rows.map(toRow);
  if (rows.length !== lock.counts.records || new Set(rows.map((r) => r._id)).size !== rows.length)
    throw new Error('The journal list is incomplete or repeats an id');
  if (keysDigest(rows) !== lock.keysSha256)
    throw new Error('The journal keys differ from the ones the builder computed');
  return { version: lock.version, rows };
}

/** Python and TypeScript sort plain ASCII in the same order, so the digests can be compared. */
function keysDigest(rows: ListRow[]): string {
  const lines = rows.flatMap((r) => r.keys.map((k) => `${r._id}\t${k}\n`));
  return createHash('sha256').update(lines.sort().join('')).digest('hex');
}
