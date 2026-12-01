import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { difference, loadExport } from './manifest';
import type { LocalExport, Manifest } from './manifest';
import { plain } from './names';
import type { Print } from './names';
import { PublicZenodo } from './zenodo';
import type { PublicRecord, Site } from './zenodo';
import type { ArchiveRecord } from './records';

const SHOWN = 50;

export interface Newest {
  record: PublicRecord;
  manifest: Manifest | null;
  entries: number | null;
}

export async function readNewest(zenodo: PublicZenodo): Promise<Newest> {
  const record = await zenodo.newest();
  const manifest = await zenodo.manifest(record);
  return { record, manifest, entries: await zenodo.entries(record, manifest) };
}

export function printNewest({ record, manifest, entries }: Newest, print: Print): void {
  print(`Newest version on Zenodo: ${record.version ?? 'no version label'}`);
  print(`  Date: ${record.date ?? 'not given'}`);
  print(`  DOI: ${record.doi}`);
  print(`  Entries: ${entries ?? 'not given'}`);
  for (const f of record.files) print(`  File: ${f.name}, ${f.size} bytes`);
  if (!manifest) print('  It has no manifest of this tool, so it came from the first Registry.');
}

function titles(local: LocalExport): Map<string, string> {
  const name = Object.keys(local.manifest.files).find((f) => f.endsWith('.jsonl'));
  if (!name) return new Map();
  const lines = readFileSync(join(local.dir, name), 'utf8').split('\n').filter(Boolean);
  return new Map(
    lines.map((line) => {
      const record = JSON.parse(line) as ArchiveRecord;
      return [record.id, plain(record.entry.publication.title, 100)];
    }),
  );
}

/** True when the newest version on Zenodo holds the same content as the export. */
export const isUnchanged = (newest: Manifest | null, local: Manifest): boolean =>
  newest?.contentHash === local.contentHash;

export function printComparison(newest: Newest, local: LocalExport, print: Print): void {
  const { manifest } = local;
  print(`Export of ${manifest.date}: ${manifest.counts.entries} entries.`);
  if (manifest.sample) print('This export holds the invented entries of a development database.');
  if (manifest.invalid.length)
    print(`${manifest.invalid.length} entries in the export do not follow the schema.`);
  if (!newest.manifest) {
    print('The whole export is new, because the newest version cannot be compared with it.');
    return;
  }
  if (isUnchanged(newest.manifest, manifest)) {
    print('Nothing changed since the newest version, so no new version is needed.');
    return;
  }
  const { added, changed, gone } = difference(newest.manifest, manifest);
  print(`${added.length} new, ${changed.length} changed, ${gone.length} gone.`);
  const names = titles(local);
  for (const [word, ids] of [
    ['New', added],
    ['Changed', changed],
    ['Gone', gone],
  ] as const) {
    for (const id of ids.slice(0, SHOWN))
      print(`  ${word}: ${plain(id, 40)} ${names.get(id) ?? ''}`.trimEnd());
    if (ids.length > SHOWN) print(`  and ${ids.length - SHOWN} more`);
  }
}

export interface StatusOptions {
  site: Site;
  /** The folder of the export, or undefined when there is none yet. */
  dir?: string;
  print: Print;
  signal?: AbortSignal;
  retryMs?: number;
}

export async function runStatus({ site, dir, print, ...net }: StatusOptions): Promise<void> {
  const local = dir ? loadExport(dir) : undefined;
  const newest = await readNewest(new PublicZenodo(site, net));
  printNewest(newest, print);
  if (local) printComparison(newest, local, print);
  else print('There is no export on this computer to compare with it. Run the export first.');
}
