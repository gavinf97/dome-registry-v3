import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isObject, SafeError, SCHEMA_VERSION } from './names';

const SCHEMA = join(__dirname, '../../schema/vendor/v1.0.0/dome-registry-schema.json');
const FLAG_KINDS = ['retracted', 'concern', 'other'] as const;

export interface Flag {
  kind: (typeof FLAG_KINDS)[number];
  at: string;
  reason: string;
  role: string;
}

/** What the list says about an entry. Nothing about a person is kept but the authors of the paper. */
export interface Summary {
  id: string;
  version: number;
  publishedAt: string | null;
  authorship: 'ai' | 'human';
  journal?: { id: string; name: string };
  flag?: Flag;
}

export interface SchemaDoc {
  shortid: string;
  score: number;
  publication: Record<string, unknown>;
  [key: string]: unknown;
}

/** One entry in the archive. */
export interface ArchiveRecord extends Summary {
  uri: string;
  detailsVersion: string;
  details: Record<string, unknown>;
  entry: SchemaDoc;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function parseFlag(id: string, value: unknown): Flag | undefined {
  if (value === undefined || value === null) return undefined;
  const kind = isObject(value) ? FLAG_KINDS.find((k) => k === value.kind) : undefined;
  if (!isObject(value) || !kind)
    throw new SafeError(`Entry ${id} has a flag of a kind this tool does not know.`);
  return { kind, at: text(value.at), reason: text(value.reason), role: text(value.role) };
}

export function parseSummary(value: unknown): Summary {
  if (!isObject(value) || typeof value.id !== 'string' || !/^[A-Za-z0-9_-]{4,40}$/.test(value.id))
    throw new SafeError('The entry list holds a row without a usable id.');
  const { id, version, authorship, journalRef } = value;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
    throw new SafeError(`Entry ${id} has no version number.`);
  if (authorship !== 'ai' && authorship !== 'human')
    throw new SafeError(`Entry ${id} does not say how it was written.`);
  const flag = parseFlag(id, value.flag);
  return {
    id,
    version,
    publishedAt: text(value.publishedAt) || null,
    authorship,
    ...(isObject(journalRef)
      ? { journal: { id: text(journalRef.id), name: text(journalRef.name) } }
      : {}),
    ...(flag ? { flag } : {}),
  };
}

type Shape = { properties?: Record<string, Shape> };

/** Keeps only what the schema names. `user` is in the schema and never in the archive. */
export function keepSchemaKeys(): (document: unknown, dropped: Set<string>) => unknown {
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as Shape;
  const keep = (value: unknown, shape: Shape, path: string, dropped: Set<string>): unknown => {
    if (!shape.properties || !isObject(value)) return value;
    const kept: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      const at = path ? `${path}/${key}` : key;
      const known = Object.hasOwn(shape.properties, key) && at !== 'user';
      if (known) kept[key] = keep(inner, shape.properties[key]!, at, dropped);
      else if (at === 'x-dome-schema-version') kept[key] = inner;
      else dropped.add(at);
    }
    return kept;
  };
  return (document, dropped) => keep(document, schema, '', dropped);
}

/** The list, the schema document and the details are three calls, so they must be of one version. */
export function toRecord(summary: Summary, document: unknown, details: unknown): ArchiveRecord {
  const { id, version } = summary;
  const changed = () =>
    new SafeError(`Entry ${id} changed during the export. Nothing was kept, so run it again.`);
  if (!isObject(document) || document.shortid !== id || document.public !== true) throw changed();
  if (document['x-dome-schema-version'] !== SCHEMA_VERSION)
    throw new SafeError(`Entry ${id} does not follow schema v${SCHEMA_VERSION}.`);
  if (typeof document.update === 'number' && document.update !== version - 1) throw changed();
  if (!isObject(details) || details.entry !== id || details.version !== version) throw changed();
  return {
    ...summary,
    uri: `https://identifiers.org/dome:${id}`,
    detailsVersion: text(details.detailsVersion),
    details: isObject(details.details) ? details.details : {},
    entry: document as SchemaDoc,
  };
}

export const sha256 = (data: string | Buffer): string =>
  createHash('sha256').update(data).digest('hex');
export const md5 = (data: string | Buffer): string => createHash('md5').update(data).digest('hex');

/** The same text for the same value, in whatever order its keys came. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (!isObject(value)) return JSON.stringify(value) ?? 'null';
  const pairs = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`);
  return `{${pairs.join(',')}}`;
}

/** What a reader would see as the entry. Database ids and the version of the details form are left out. */
export function recordHash({ detailsVersion: _, entry, ...rest }: ArchiveRecord): string {
  const { _id, __v, ...content } = entry;
  return sha256(canonical({ ...rest, entry: content }));
}

/** Does not depend on the order of the entries or on the day of the export. */
export function contentHash(entries: Record<string, string>): string {
  const lines = Object.keys(entries)
    .sort()
    .map((id) => `${id} ${entries[id]}\n`);
  return sha256(`schema ${SCHEMA_VERSION}\n${lines.join('')}`);
}
