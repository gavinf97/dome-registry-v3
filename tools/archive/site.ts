import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isObject, SafeError, SITE_FILE } from './names';
import type { Print } from './names';
import { readNewest } from './status';
import type { Newest } from './status';
import { LIVE, PublicZenodo } from './zenodo';
import type { Site } from './zenodo';

const OLD_FORMAT = 'The copies so far come from the first Registry and use its format.';

/** The form that the Download page reads. */
export function siteFile({ record, manifest, entries }: Newest, site: Site = LIVE) {
  return {
    conceptDoi: record.conceptDoi,
    conceptUrl: `https://doi.org/${record.conceptDoi}`,
    versionDoi: record.doi,
    versionUrl: `https://doi.org/${record.doi}`,
    version: record.version,
    date: record.date,
    entries,
    files: record.files.map(({ name, size }) => ({
      name,
      size,
      url: `${site.origin}/records/${record.id}/files/${encodeURIComponent(name)}?download=1`,
    })),
    // Right for as long as the newest version is one of the old copies.
    ...(manifest ? {} : { note: OLD_FORMAT }),
  };
}

export interface RefreshOptions {
  site: Site;
  path?: string;
  /** The version that must be the newest one, after a publish. */
  expect?: string;
  print: Print;
  signal?: AbortSignal;
  retryMs?: number;
}

/** Writes registry-ui/public/archive.json from the public record. Uses no token. */
export async function refreshSite(options: RefreshOptions): Promise<boolean> {
  const { site, print, expect, signal, retryMs } = options;
  if (site.kind !== 'live') throw new SafeError('The site never shows a record of the sandbox.');
  const newest = await readNewest(new PublicZenodo(site, { signal, retryMs }));
  if (expect && newest.record.id !== expect) return false;
  const path = options.path ?? SITE_FILE;
  const text = `${JSON.stringify(siteFile(newest, site), null, 2)}\n`;
  if (existsSync(path) && readFileSync(path, 'utf8') === text) {
    print('The Download page already shows the newest version.');
    return true;
  }
  const old: unknown = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  writeFileSync(`${path}.new`, text);
  renameSync(`${path}.new`, path);
  const from = isObject(old) && typeof old.version === 'string' ? old.version : 'no version';
  print(`The Download page changes from ${from} to ${newest.record.version ?? newest.record.doi}.`);
  print('Commit registry-ui/public/archive.json.');
  return true;
}
