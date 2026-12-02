import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { AskPerson } from './confirm';
import { assertFiles } from './draft';
import { DRAFT_NOTE, loadExport } from './manifest';
import type { LocalExport } from './manifest';
import { describe, EXIT, isObject, SafeError } from './names';
import type { Print } from './names';
import { HttpError } from './net';
import { refreshSite } from './site';
import { Deposits, draftAddress } from './zenodo';
import type { Site } from './zenodo';

export interface PublishOptions {
  site: Site;
  dir: string | undefined;
  draft: string;
  token: string;
  confirm: boolean;
  askPerson: AskPerson;
  print: Print;
  signal?: AbortSignal;
  retryMs?: number;
  sitePath?: string;
  /** Zenodo can take a moment to show a version it has published. */
  waitMs?: number;
}

/** Only a draft that the draft command made from this export, on this computer. */
export function assertOwnDraft({ dir }: LocalExport, site: Site, draft: string): void {
  const path = join(dir, DRAFT_NOTE);
  let note: unknown = null;
  try {
    note = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  } catch {
    // Refused below.
  }
  if (
    !isObject(note) ||
    note.draft !== draft ||
    note.kind !== site.kind ||
    note.concept !== site.concept
  )
    throw new SafeError(
      `Draft ${draft} was not made from this export. Choose its export with --export.`,
    );
}

async function assertDraft(deposits: Deposits, draft: string, local: LocalExport): Promise<void> {
  const found = await deposits.get(draft);
  if (found.submitted) throw new SafeError(`${draft} is already published.`);
  if (found.metadata.version !== local.manifest.version)
    throw new SafeError('The version of the draft is not the version of the export.');
  await assertFiles(deposits, draft, local);
}

/** Publishes one draft after a person typed its number, then writes the file of the Download page. */
export async function runPublish(options: PublishOptions): Promise<number> {
  const { site, draft, print, signal, retryMs } = options;
  if (!/^\d{1,12}$/.test(draft))
    throw new SafeError('Give the number of the draft with --draft.', EXIT.usage);
  const local = loadExport(options.dir);
  if (local.manifest.sample && site.kind === 'live')
    throw new SafeError('This export holds invented entries, so it may not be published.');
  assertOwnDraft(local, site, draft);
  const deposits = new Deposits(site, options.token, { signal, retryMs, write: options.confirm });
  await assertDraft(deposits, draft, local);
  print(`Draft ${draft}, ${draftAddress(site, draft)}`);
  print(
    `Version ${local.manifest.version}, ${local.manifest.counts.entries} entries, ${local.files.length} files that match the export.`,
  );
  if (!options.confirm) {
    print('Dry run finished, and nothing was published. Add --confirm to publish.');
    return EXIT.ok;
  }
  await options.askPerson(draft);
  // A person may have taken a while to answer, so everything is checked again.
  await assertDraft(deposits, draft, local);
  try {
    await deposits.publish(draft);
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) throw err;
    throw new SafeError(
      `${describe(err)} It may have been published. Look at ${site.origin}/records/${draft} before you try again.`,
    );
  }
  print(`Published version ${local.manifest.version}: ${site.origin}/records/${draft}`);
  if (site.kind !== 'live') return EXIT.ok;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await pause(options.waitMs ?? 5000);
    const refresh = { site, print, retryMs, expect: draft, path: options.sitePath };
    if (await refreshSite(refresh).catch(() => false)) return EXIT.ok;
  }
  print('Zenodo does not show it yet. Run refresh-site in a few minutes.');
  return EXIT.later;
}
