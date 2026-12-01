import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { schemaChecker } from '../migrate/schema-document';
import { toCsv } from './csv';
import { FORMAT, MANIFEST } from './manifest';
import type { Manifest } from './manifest';
import { ARCHIVE_REPORTS, CONCEPT, isObject, plain, SafeError, SCHEMA_VERSION } from './names';
import type { Print } from './names';
import { Client, HttpError, isLoopback, registryOrigin } from './net';
import {
  contentHash,
  keepSchemaKeys,
  md5,
  parseSummary,
  recordHash,
  sha256,
  toRecord,
} from './records';
import type { ArchiveRecord, Summary } from './records';

const PAGE = 100;
const MAX_PAGES = 500;
const SAMPLE_DATABASE = 'dome_registry_v3_dev';

export interface ExportOptions {
  origin: string;
  allowInvalid?: boolean;
  allowSample?: boolean;
  perSecond?: number;
  root?: string;
  now?: Date;
  print: Print;
  signal?: AbortSignal;
  retryMs?: number;
}

/** Every public entry, once. A row that moved between two pages while reading shows as a wrong total. */
async function readList(client: Client): Promise<Map<string, Summary>> {
  const found = new Map<string, Summary>();
  let total = -1;
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = await client.json(
      'GET',
      `/api/entries?sort=title&limit=${PAGE}&skip=${page * PAGE}`,
    );
    if (!isObject(answer) || !Array.isArray(answer.items) || !Number.isInteger(answer.total))
      throw new SafeError('The entry list is not in the form this tool knows.');
    if (total !== -1 && answer.total !== total)
      throw new SafeError('Entries were added or removed during the export. Run it again.');
    total = answer.total as number;
    for (const summary of answer.items.map(parseSummary)) found.set(summary.id, summary);
    if ((page + 1) * PAGE >= total || answer.items.length === 0) break;
  }
  if (found.size !== total)
    throw new SafeError(
      `The list says ${total} entries and gave ${found.size}. Nothing was kept, so run it again.`,
    );
  return found;
}

async function readHealth(client: Client): Promise<{ sample: boolean }> {
  const health = await client.json('GET', '/api/health/ready').catch(() => null);
  if (!isObject(health) || health.status !== 'ready' || typeof health.database !== 'string')
    throw new SafeError(`The Registry at ${client.origin} is not ready. Start it and try again.`);
  if (health.schemaVersion !== SCHEMA_VERSION)
    throw new SafeError(`The Registry does not use schema v${SCHEMA_VERSION}.`);
  return { sample: health.database === SAMPLE_DATABASE };
}

const readme = (version: string, counts: Manifest['counts'], base: string): string => `DOME Registry, version ${version}

A copy of every entry that was public in the DOME Registry on this date: ${counts.entries} entries. Each one reports on the machine learning methods of a published paper, written against DOME schema v${SCHEMA_VERSION}.

Files
  ${base}.json   all entries, with a head that holds the version and the counts
  ${base}.jsonl  the same entries, one on each line
  ${base}.csv    one row for each entry, with the 21 answers as columns
  ${MANIFEST}   checksums, counts and a hash for each entry

In the JSON files, "entry" is the DOME schema document, "details" holds the optional details, "authorship" says whether a tool drafted any answer, and "flag" is a notice about the paper or the entry. An entry without a flag has no notice. Removed entries are not in this copy.

In the CSV file, a cell that a spreadsheet could read as a formula starts with an apostrophe. The JSON files hold the exact text.

Licence
  Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/
  The licence covers the entries. The papers have their own terms.

How to cite
  DOME Registry (version ${version}). Zenodo. https://doi.org/10.5281/zenodo.${CONCEPT}
  That DOI leads to the newest version. Use the DOI on the Zenodo page to cite this one.
  Please also cite the paper: Attafi OA et al. DOME Registry: implementing community-wide recommendations for reporting machine learning in biology. GigaScience (2024). https://doi.org/10.1093/gigascience/giae094
`;

export async function runExport(options: ExportOptions): Promise<string> {
  const { print, signal } = options;
  const now = options.now ?? new Date();
  const date = now.toISOString().slice(0, 10);
  const version = date.replaceAll('-', '.');
  const origin = registryOrigin(options.origin);
  const client = new Client({
    origin,
    signal,
    perSecond: options.perSecond ?? 8,
    retryMs: options.retryMs,
  });

  const { sample } = await readHealth(client);
  if (sample && !options.allowSample)
    throw new SafeError(
      'This Registry runs on the development database, which holds invented entries. Start it on the real copy.',
    );
  const list = await readList(client);
  if (!list.size) throw new SafeError('The Registry has no public entries. Nothing was written.');
  print(`Reading ${list.size} entries from ${origin}.`);

  const problemsOf = schemaChecker();
  const keep = keepSchemaKeys();
  const dropped = new Set<string>();
  const invalid: Manifest['invalid'] = [];
  const records: ArchiveRecord[] = [];
  for (const summary of list.values()) {
    const base = `/api/entries/${encodeURIComponent(summary.id)}`;
    const read = (name: string) =>
      client.json('GET', `${base}/${name}`).catch((err: unknown) => {
        if (err instanceof HttpError && (err.status === 404 || err.status === 410))
          throw new SafeError(`Entry ${summary.id} was removed during the export. Run it again.`);
        throw err;
      });
    const document = await read('schema.json');
    const details = await read('details.json');
    const record = toRecord(summary, keep(document, dropped), details);
    const problems = isObject(document) ? problemsOf(document) : ['not an object'];
    if (problems.length)
      invalid.push({ id: summary.id, problems: [...new Set(problems)].slice(0, 20) });
    records.push(record);
    if (records.length % 200 === 0) print(`  ${records.length} of ${list.size}`);
  }

  const again = await readList(client);
  const same = (a: Summary, b: Summary | undefined) => JSON.stringify(a) === JSON.stringify(b);
  if (again.size !== list.size || [...list.values()].some((s) => !same(s, again.get(s.id))))
    throw new SafeError('Entries changed during the export. Nothing was kept, so run it again.');

  if (dropped.size)
    print(`Left out, because the schema does not name it: ${[...dropped].map((d) => plain(d)).join(', ')}`);
  for (const { id, problems } of invalid.slice(0, 50))
    print(`Not valid: ${id} (${problems.map((p) => plain(p)).join('; ')})`);
  if (invalid.length && !options.allowInvalid)
    throw new SafeError(
      `${invalid.length} entries do not follow the schema. Nothing was written. Use --allow-invalid to list them in the manifest instead.`,
    );

  records.sort((a, b) => (a.id < b.id ? -1 : 1));
  const entries = Object.fromEntries(records.map((r) => [r.id, recordHash(r)]));
  const ai = records.filter((r) => r.authorship === 'ai').length;
  const counts = {
    entries: records.length,
    flagged: records.filter((r) => r.flag).length,
    withDetails: records.filter((r) => Object.keys(r.details).length).length,
    ai,
    human: records.length - ai,
  };
  const head = {
    version,
    date,
    schemaVersion: SCHEMA_VERSION,
    detailsVersion: records[0]!.detailsVersion,
    origin: isLoopback(origin) ? ('local' as const) : ('public' as const),
    sample,
    counts,
    contentHash: contentHash(entries),
  };
  const base = `DOME_Registry_${date}`;
  const files: Record<string, string> = {
    [`${base}.json`]: `${JSON.stringify(
      {
        metadata: {
          name: 'DOME Registry',
          ...head,
          licence: 'CC BY 4.0',
          conceptDoi: `10.5281/zenodo.${CONCEPT}`,
        },
        entries: records,
      },
      null,
      1,
    )}\n`,
    [`${base}.jsonl`]: records.map((r) => `${JSON.stringify(r)}\n`).join(''),
    [`${base}.csv`]: toCsv(records),
    'README.txt': readme(version, counts, base),
  };
  const manifest: Manifest = {
    format: FORMAT,
    formatVersion: 1,
    ...head,
    invalid,
    files: Object.fromEntries(
      Object.entries(files).map(([name, text]) => {
        const bytes = Buffer.from(text);
        return [name, { size: bytes.length, sha256: sha256(bytes), md5: md5(bytes) }];
      }),
    ),
    entries,
  };

  // Written beside and renamed at the end, so a folder with a manifest is always whole.
  const root = options.root ?? ARCHIVE_REPORTS;
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const partial = join(root, `.partial-${stamp}-${process.pid}`);
  mkdirSync(partial, { recursive: true, mode: 0o700 });
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(partial, name), text, { flag: 'wx', mode: 0o600 });
  writeFileSync(join(partial, MANIFEST), `${JSON.stringify(manifest, null, 1)}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  const dir = join(root, stamp);
  renameSync(partial, dir);
  print(
    `Wrote ${counts.entries} entries (${counts.flagged} flagged, ${counts.withDetails} with details) to ${relative(resolve(root, '../..'), dir)}.`,
  );
  if (invalid.length) print(`${invalid.length} entries do not follow the schema and are listed.`);
  print(`Content hash ${manifest.contentHash}`);
  return dir;
}
