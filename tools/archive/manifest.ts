import { closeSync, constants, existsSync, fstatSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARCHIVE_REPORTS, isObject, SafeError, SCHEMA_VERSION } from './names';
import { contentHash, md5, sha256 } from './records';

export const MANIFEST = 'manifest.json';
/** Says which draft was made from an export. It stays on this machine. */
export const DRAFT_NOTE = 'draft.json';
export const FORMAT = 'dome-registry-archive';

export interface FileEntry {
  size: number;
  sha256: string;
  md5: string;
}

export interface Manifest {
  format: typeof FORMAT;
  formatVersion: 1;
  version: string;
  date: string;
  schemaVersion: string;
  detailsVersion: string;
  /** Where the export was read. The address itself is not kept. */
  origin: 'local' | 'public';
  /** True for the invented entries of a development database. */
  sample: boolean;
  counts: { entries: number; flagged: number; withDetails: number; ai: number; human: number };
  contentHash: string;
  invalid: { id: string; problems: string[] }[];
  files: Record<string, FileEntry>;
  /** Short id to the hash of its content. */
  entries: Record<string, string>;
}

const HASH = /^[0-9a-f]{64}$/;
export const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

/** Reads a manifest from a file or from Zenodo. Null when it is something else. */
export function parseManifest(text: string): Manifest | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value) || value.format !== FORMAT || value.formatVersion !== 1) return null;
  const { counts, entries, files, version, date } = value;
  const good =
    isObject(counts) &&
    Number.isInteger(counts.entries) &&
    isObject(entries) &&
    isObject(files) &&
    Array.isArray(value.invalid) &&
    /^\d{4}\.\d\d\.\d\d$/.test(String(version)) &&
    /^\d{4}-\d\d-\d\d$/.test(String(date)) &&
    (value.origin === 'local' || value.origin === 'public') &&
    typeof value.sample === 'boolean' &&
    Object.keys(entries).length === counts.entries &&
    Object.values(entries).every((h) => HASH.test(String(h))) &&
    value.schemaVersion === SCHEMA_VERSION &&
    value.contentHash === contentHash(entries as Record<string, string>);
  return good ? (value as unknown as Manifest) : null;
}

export interface LocalFile {
  name: string;
  bytes: Buffer;
  md5: string;
}

export interface LocalExport {
  dir: string;
  manifest: Manifest;
  files: LocalFile[];
}

export function latestExport(root = ARCHIVE_REPORTS): string | undefined {
  if (!existsSync(root)) return undefined;
  const name = readdirSync(root)
    .filter((n) => /^\d{4}-\d\d-\d\dT[\d-]+Z$/.test(n) && existsSync(join(root, n, MANIFEST)))
    .sort()
    .at(-1);
  return name && join(root, name);
}

function readPlain(path: string): Buffer {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    throw new SafeError('A file of the export is missing. Run the export again.');
  }
  try {
    if (!fstatSync(fd).isFile()) throw new SafeError('The export holds something that is not a file.');
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Reads an export and checks every file against its manifest, so a changed file is never sent. */
export function loadExport(dir: string | undefined): LocalExport {
  if (!dir) throw new SafeError('There is no export yet. Run the export first.');
  const bytes = readPlain(join(dir, MANIFEST));
  const manifest = parseManifest(bytes.toString('utf8'));
  if (!manifest) throw new SafeError('The manifest of the export is not complete. Export again.');
  const files = Object.entries(manifest.files).map(([name, expected]) => {
    if (!FILE_NAME.test(name) || name === MANIFEST || name === DRAFT_NOTE)
      throw new SafeError('The manifest names a file it should not.');
    const content = readPlain(join(dir, name));
    const found = { size: content.length, sha256: sha256(content), md5: md5(content) };
    if (
      found.size !== expected.size ||
      found.sha256 !== expected.sha256 ||
      found.md5 !== expected.md5
    )
      throw new SafeError(`${name} changed after the export. Run the export again.`);
    return { name, bytes: content, md5: found.md5 };
  });
  files.push({ name: MANIFEST, bytes, md5: md5(bytes) });
  return { dir, manifest, files };
}

export interface Difference {
  added: string[];
  changed: string[];
  gone: string[];
}

export function difference(from: Manifest, to: Manifest): Difference {
  const before = from.entries;
  const after = to.entries;
  const ids = Object.keys(after).sort();
  return {
    added: ids.filter((id) => !Object.hasOwn(before, id)),
    changed: ids.filter((id) => Object.hasOwn(before, id) && before[id] !== after[id]),
    gone: Object.keys(before)
      .filter((id) => !Object.hasOwn(after, id))
      .sort(),
  };
}
