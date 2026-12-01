import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DRAFT_NOTE, loadExport } from './manifest';
import type { LocalExport, Manifest } from './manifest';
import { describe, isObject, LICENCE, plain, SafeError } from './names';
import type { Print } from './names';
import { isUnchanged, printComparison, printNewest, readNewest } from './status';
import { Deposits, draftAddress, PublicZenodo } from './zenodo';
import type { Deposition, Site } from './zenodo';

export interface DraftOptions {
  site: Site;
  dir: string | undefined;
  token: string;
  confirm: boolean;
  force: boolean;
  print: Print;
  signal?: AbortSignal;
  retryMs?: number;
}

/** What a new version takes from the one before. Anything else belongs to that version alone. */
const INHERITED = [
  'title',
  'creators',
  'contributors',
  'upload_type',
  'keywords',
  'notes',
  'related_identifiers',
  'references',
  'communities',
  'grants',
  'subjects',
  'language',
];

/** Zenodo gives back empty fields as null and refuses them when they are sent. */
const withoutNulls = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, withoutNulls(v)]),
  );
};

export function describeVersion(m: Manifest): string {
  return (
    `<p>Every public entry of the DOME Registry on ${m.date}: ${m.counts.entries} reports on machine ` +
    `learning methods in biology, written against DOME schema v${m.schemaVersion}. Exported from ` +
    `DOME Registry v3.</p>` +
    `<p>The files hold the same entries as JSON, as JSON Lines and as a CSV table. README.txt explains ` +
    `them, and manifest.json gives the checksums and a hash for each entry.</p>` +
    `<p>The entries are available under CC BY 4.0, and the papers have their own terms.</p>`
  );
}

export function versionMetadata(
  current: Record<string, unknown>,
  m: Manifest,
): Record<string, unknown> {
  const kept = Object.fromEntries(
    INHERITED.filter((key) => current[key] !== undefined && current[key] !== null).map((key) => [
      key,
      withoutNulls(current[key]),
    ]),
  );
  if (!kept.title || !Array.isArray(kept.creators) || !kept.creators.length)
    throw new SafeError('The newest version gives no title or no creators, so nothing was made.');
  if (current.access_right !== undefined && current.access_right !== 'open')
    throw new SafeError('The newest version is not open. Set its access on Zenodo first.');
  return {
    upload_type: 'dataset',
    ...kept,
    access_right: 'open',
    license: LICENCE,
    version: m.version,
    publication_date: m.date,
    description: describeVersion(m),
  };
}

/** Stops when anyone has a draft or an edit open. It may be somebody's work by hand. */
async function assertNoOpenDraft(deposits: Deposits, latest: Deposition): Promise<Set<string>> {
  const open = (id: string) =>
    new SafeError(
      `A draft is already open at ${draftAddress(deposits.site, id)}. Publish or discard it on Zenodo, then try again.`,
    );
  const versions = await deposits.versions();
  for (const v of versions) if (!v.submitted || v.state === 'inprogress') throw open(v.id);
  if (latest.state === 'inprogress') throw open(latest.id);
  const pending = /\/(\d{1,12})\/?$/.exec(latest.latestDraft)?.[1];
  if (latest.latestDraft && pending !== latest.id) throw open(pending ?? latest.id);
  const published = versions.map((v) => Number(v.id));
  if (published.length && Math.max(...published) !== Number(latest.id))
    throw new SafeError('Zenodo does not agree with itself on the newest version. Try again later.');
  return new Set([latest.id, ...versions.map((v) => v.id)]);
}

/** The files on Zenodo must be these files and no others. */
export async function assertFiles(deposits: Deposits, id: string, local: LocalExport) {
  const remote = await deposits.files(id);
  const want = new Map(local.files.map((f) => [f.name, f.md5]));
  const wrong = remote.filter((f) => want.get(f.name) !== f.md5);
  if (wrong.length || remote.length !== want.size)
    throw new SafeError(
      `The files of the draft are not the files of the export${wrong[0] ? `, such as ${plain(wrong[0].name, 100)}` : ''}.`,
    );
}

/** Makes one draft version and leaves it unpublished. Returns its number, or null for a dry run. */
export async function runDraft(options: DraftOptions): Promise<string | null> {
  const { site, print, signal, retryMs, confirm, force } = options;
  const local = loadExport(options.dir);
  const { manifest } = local;
  if (manifest.sample && site.kind === 'live')
    throw new SafeError('This export holds invented entries, so it may not go to Zenodo.');

  const newest = await readNewest(new PublicZenodo(site, { signal, retryMs }));
  printNewest(newest, print);
  printComparison(newest, local, print);
  if (isUnchanged(newest.manifest, manifest) && !force) {
    print('No draft was made. Use --force to make one anyway.');
    return null;
  }
  if (newest.entries !== null && manifest.counts.entries < newest.entries && !force)
    throw new SafeError(
      `The export has ${manifest.counts.entries} entries and the newest version has ${newest.entries}. Check why, then use --force.`,
    );

  const deposits = new Deposits(site, options.token, { signal, retryMs, write: confirm });
  const latest = await deposits.get(newest.record.id);
  if (!latest.submitted) throw new SafeError('The newest version is not published. Stopped.');
  const known = await assertNoOpenDraft(deposits, latest);
  const metadata = versionMetadata(latest.metadata, manifest);

  print(`New version ${manifest.version} of "${plain(metadata.title)}", concept ${site.concept}.`);
  if (latest.metadata.license !== LICENCE)
    print(`The licence changes from ${plain(latest.metadata.license, 40) || 'none'} to ${LICENCE}.`);
  for (const f of local.files) print(`  ${f.name}, ${f.bytes.length} bytes, md5 ${f.md5}`);
  if (!confirm) {
    print('Dry run finished, and nothing was sent to Zenodo. Add --confirm to make the draft.');
    return null;
  }

  const before = await deposits.clock();
  let id: string;
  let draft: Deposition;
  try {
    id = await deposits.newVersion(latest.id);
    draft = await deposits.get(id);
  } catch (err) {
    throw new SafeError(
      `${describe(err)} A draft may have been made and was left alone. Look at ${site.origin}/me/uploads before you try again.`,
    );
  }
  // Zenodo answers with the open draft when there is one, so a draft that is older is not ours.
  if (known.has(id) || draft.submitted || !(draft.created >= before - 2000))
    throw new SafeError(
      `Zenodo answered with a draft this command may not have made, ${draftAddress(site, id)}. It was left alone.`,
    );

  try {
    print(`Made draft ${id}.`);
    for (const f of await deposits.files(id)) await deposits.removeFile(id, f.fileId);
    for (const f of local.files) {
      print(`  Sending ${f.name}`);
      if ((await deposits.upload(draft, f.name, f.bytes)) !== f.md5)
        throw new SafeError(`Zenodo stored a different ${f.name} from the one sent.`);
    }
    await deposits.setMetadata(id, metadata);
    await assertFiles(deposits, id, local);
    const after = await deposits.get(id);
    if (after.submitted || after.metadata.version !== manifest.version)
      throw new SafeError('The draft does not hold what was sent.');
    writeFileSync(
      join(local.dir, DRAFT_NOTE),
      `${JSON.stringify({ draft: id, kind: site.kind, concept: site.concept })}\n`,
      { mode: 0o600 },
    );
  } catch (err) {
    print(`${describe(err)} Discarding draft ${id}, which this command made.`);
    // Without the stop signal, so that an interrupted run still cleans up after itself.
    await new Deposits(site, options.token, { write: true, retryMs }).discard(id).catch(() => {
      print(`Draft ${id} could not be discarded. Discard it at ${draftAddress(site, id)}.`);
    });
    throw err instanceof SafeError ? err : new SafeError(describe(err));
  }
  print(`The draft is ready and not published: ${draftAddress(site, id)}`);
  if (site.kind === 'live')
    print(`To publish it, a person runs: npm run archive -- publish --draft ${id} --confirm`);
  return id;
}
