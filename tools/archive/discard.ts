import { unlinkSync } from "node:fs";
import { join } from "node:path";
import { DRAFT_NOTE, loadExport } from "./manifest";
import { EXIT, SafeError } from "./names";
import type { Print } from "./names";
import { assertOwnDraft } from "./publish";
import { Deposits, draftAddress } from "./zenodo";
import type { Site } from "./zenodo";

export interface DiscardOptions {
  site: Site;
  dir: string | undefined;
  draft: string;
  token: string;
  confirm: boolean;
  print: Print;
  signal?: AbortSignal;
  retryMs?: number;
}

/**
 * Deletes a draft that the draft command made from this export, so that a newer export can take
 * its place. Nothing published can be deleted, and a draft made in any other way is left alone.
 */
export async function runDiscard(options: DiscardOptions): Promise<number> {
  const { site, draft, print, signal, retryMs } = options;
  if (!/^\d{1,12}$/.test(draft))
    throw new SafeError(
      "Give the number of the draft with --draft.",
      EXIT.usage,
    );
  const local = loadExport(options.dir);
  assertOwnDraft(local, site, draft);
  const deposits = new Deposits(site, options.token, {
    signal,
    retryMs,
    write: options.confirm,
  });
  const found = await deposits.get(draft);
  if (found.submitted)
    throw new SafeError(`${draft} is published, so it stays.`);
  print(
    `Draft ${draft}, ${draftAddress(site, draft)}, made from the export of ${local.manifest.date}.`,
  );
  if (!options.confirm) {
    print(
      "Dry run finished, and nothing was deleted. Add --confirm to discard it.",
    );
    return EXIT.ok;
  }
  await deposits.discard(draft);
  unlinkSync(join(local.dir, DRAFT_NOTE));
  print(`Discarded draft ${draft}. Nothing was published.`);
  return EXIT.ok;
}
