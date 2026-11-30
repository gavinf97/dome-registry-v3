import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BSON, type Document } from 'mongodb';
import { takeLock } from '../clone/lock';
import { describeError, SafeError, TARGET_DATABASE } from '../clone/names';
import { writeReport } from '../clone/report';
import type { ServerAddress } from '../clone/uri-file';
import { seal } from './audit';
import { openMigrationDb, type MigrationDb } from './database';
import { mapReview, type Mapped, type MapResult } from './map-review';

export const EXIT = { ok: 0, refused: 1, usage: 2, needsDecision: 3, interrupted: 130 } as const;

export interface MigrateOptions {
  address: ServerAddress;
  confirm: boolean;
  remoteApproved: boolean;
  limit?: number;
  signingKey?: string;
  journals: Map<string, string>;
  /** Short ids to leave out. Reviews that are not public are always left out. */
  exclude?: Set<string>;
  print: (line: string) => void;
  askPerson: () => Promise<void>;
  signal?: AbortSignal;
  reportDirectory?: string;
  lockDirectory?: string;
  /** Tests use this to stop between two writes. */
  afterWrite?: (collection: string) => Promise<void>;
}

/** Unique indexes that make a second run safe. `npm run indexes` in registry-ws makes them. */
const NEEDED_INDEXES = {
  entries: ['shortid', 'uuid', 'legacy.v1Id'],
  revisions: ['entryId,versionNumber'],
  audit_events: ['stream,seq'],
} as const;

export function readExcludeFile(path: string): Set<string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new SafeError('The list of entries to leave out could not be read as JSON.');
  }
  if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== 'string' || !/^\w{1,40}$/.test(id)))
    throw new SafeError('The list of entries to leave out must be an array of short ids.');
  return new Set(parsed as string[]);
}

export function readJournalFile(path: string): Map<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new SafeError('The journal mapping file could not be read as JSON.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new SafeError('The journal mapping must be an object of short id to journal id.');
  for (const [shortid, id] of Object.entries(parsed))
    if (!shortid || typeof id !== 'string' || !/^[A-Za-z0-9][\w:.-]{0,79}$/.test(id))
      throw new SafeError('The journal mapping holds something that is not a journal id.');
  return new Map(Object.entries(parsed as Record<string, string>));
}

type State =
  | 'imported'
  | 'to import'
  | 'unchanged'
  | 'completed'
  | 'edited since import'
  | 'source changed, entry left alone'
  | 'incomplete, needs a person'
  | 'conflict'
  | 'not reached';

export async function runMigration(options: MigrateOptions): Promise<number> {
  if (options.confirm && !options.signingKey)
    throw new SafeError(
      'Writing needs --signing-key-file, the key that the API uses on this database.',
    );
  const release = takeLock('migrate', options.lockDirectory);
  const report: Document = {
    runId: randomUUID(),
    mode: options.confirm ? 'write' : 'dry run',
    database: TARGET_DATABASE,
    startedAt: new Date().toISOString(),
    result: 'not finished',
    problems: [],
  };
  let db: MigrationDb | undefined;
  let code: number = EXIT.refused;
  let lookup: Document | undefined;
  try {
    db = await openMigrationDb(options.address, 'read', options.remoteApproved);
    const work = await survey(db, options, report);
    lookup = work.lookup;
    await db.close();
    db = undefined;
    if (options.confirm) {
      if (work.missingIndexes.length)
        throw new SafeError(
          `Unique indexes are missing: ${work.missingIndexes.join('; ')}. Run "npm run indexes -- --confirm" in registry-ws first.`,
        );
      await options.askPerson();
      db = await openMigrationDb(options.address, 'write', options.remoteApproved);
      await write(db, options, work);
    }
    code = summarise(options, work, report);
  } catch (err) {
    report.result = 'stopped. The same command can be run again';
    (report.problems as string[]).push(describeError(err));
    code = err instanceof SafeError ? err.exitCode : EXIT.refused;
  } finally {
    await db?.close().catch(() => undefined);
    report.finishedAt = new Date().toISOString();
    release();
  }
  for (const problem of report.problems as string[]) options.print(`Problem: ${problem}`);
  options.print(`Result: ${report.result}. Exit code ${code}.`);
  options.print(`Report: ${writeReport('migrate', report, options.reportDirectory)}`);
  if (lookup && !options.confirm)
    options.print(
      `For the journal lookup: ${writeReport('migrate-journal-lookup', lookup, options.reportDirectory)}`,
    );
  return code;
}

interface Work {
  ready: Mapped[];
  states: Map<string, State>;
  existing: Map<string, Document>;
  revisionIds: Set<string>;
  events: Map<string, Document[]>;
  missingIndexes: string[];
  lookup: Document;
}

/** Reads everything, maps it in memory and reports. Writes nothing to the database. */
async function survey(db: MigrationDb, options: MigrateOptions, report: Document): Promise<Work> {
  const collections = await db.collections();
  for (const name of ['reviews', 'users'])
    if (!collections.includes(name))
      throw new SafeError(`${TARGET_DATABASE} has no ${name} collection. Run the copy first.`);
  if (collections.includes('reviews-new'))
    options.print('reviews-new is present. It holds another schema and is ignored.');
  report.ignored = collections.includes('reviews-new') ? ['reviews-new'] : [];

  const context = { owners: await db.owners(), journals: options.journals };
  const results: MapResult[] = [];
  for await (const raw of db.rawReviews()) results.push(mapReview(raw, context));

  const ready: Mapped[] = [];
  const blocked: { v1Id: string; shortid: string | null; reasons: string[] }[] = [];
  for (const result of results) {
    if (result.state === 'ready') ready.push(result.mapped);
    else blocked.push({ v1Id: result.v1Id, shortid: result.shortid, reasons: result.reasons });
  }
  // Two records with one public id cannot both keep it, so a person decides. Neither is imported.
  const shortids = groups(ready, (m) => [m.shortid]);
  const uuids = groups(ready, (m) => [m.uuid]);
  const clashing = new Set([...shortids, ...uuids].flatMap(([, members]) => members));
  for (const m of clashing)
    blocked.push({
      v1Id: m.v1Id,
      shortid: m.shortid,
      reasons: ['another record has the same short id or uuid'],
    });
  // v3 holds what is live and published. Drafts stay in the raw copy.
  const drafts = ready.filter((m) => !m.isPublic).length;
  const usable = ready.filter(
    (m) => !clashing.has(m) && m.isPublic && !options.exclude?.has(m.shortid),
  );

  const has = (name: string) => collections.includes(name);
  const entries = has('entries') ? await db.all('entries') : [];
  const revisionIds = has('revisions') ? await db.all('revisions', { _id: 1 }) : [];
  const eventList = has('audit_events') ? await db.all('audit_events') : [];
  const work: Work = {
    ready: usable,
    states: new Map(),
    existing: new Map(
      entries.filter((e) => e.legacy?.v1Id).map((e) => [e.legacy.v1Id as string, e]),
    ),
    revisionIds: new Set(revisionIds.map((r) => String(r._id))),
    events: Map.groupBy(
      eventList.sort((a, b) => a.seq - b.seq),
      (e) => e.stream as string,
    ),
    missingIndexes: [],
    lookup: {},
  };
  for (const [collection, needed] of Object.entries(NEEDED_INDEXES)) {
    const found = has(collection) ? await db.uniqueIndexes(collection) : [];
    for (const index of needed)
      if (!found.includes(index)) work.missingIndexes.push(`${collection} ${index}`);
  }
  const taken = new Map(
    entries.flatMap((e) => [
      [`s:${e.shortid}`, e],
      [`u:${e.uuid}`, e],
      [`i:${e._id}`, e],
    ]),
  );
  for (const m of usable) work.states.set(m.v1Id, stateOf(m, work, taken));

  const pending = usable.filter((m) => work.states.get(m.v1Id) === 'to import');
  for (const m of pending.slice(options.limit ?? pending.length))
    work.states.set(m.v1Id, 'not reached');

  const knownShortids = new Set(usable.map((m) => m.shortid));
  Object.assign(report, {
    reviews: results.length,
    published: usable.length,
    draftsLeftOut: drafts,
    listedLeftOut: ready.filter((m) => m.isPublic && options.exclude?.has(m.shortid)).length,
    users: context.owners.size,
    blocked,
    duplicateShortids: shortids.map(([id, members]) => ({
      shortid: id,
      records: members.map((m) => m.v1Id),
    })),
    duplicatePapers: (['doi', 'pmid', 'pmcid'] as const).flatMap((kind) =>
      groups(usable, (m) => [m.entry.normalised[kind] as string | undefined]).map(
        ([id, members]) => ({
          kind,
          id,
          shortids: members.map((m) => m.shortid),
        }),
      ),
    ),
    shortidsDifferingByCase: groups(usable, (m) => [m.shortid.toLowerCase()]).map(([, m]) =>
      m.map((x) => x.shortid),
    ),
    scoreDifferences: usable
      .filter((m) => m.scores.old !== m.scores.new)
      .map((m) => ({ shortid: m.shortid, old: m.scores.old, new: m.scores.new })),
    journalsUnresolved: usable.filter((m) => m.entry.journalId === null).map((m) => m.shortid),
    journalMappingUnknownShortids: [...options.journals.keys()].filter(
      (id) => !knownShortids.has(id),
    ),
    notes: noteTable(usable),
    missingIndexes: work.missingIndexes,
  });
  work.lookup = Object.fromEntries(
    // Only published entries reach this point. No draft is sent to any other service.
    usable.map((m) => [
      m.shortid,
      { ...m.entry.normalised, journalText: m.revision.publication.journal, public: m.isPublic },
    ]),
  );
  return work;
}

function groups(
  items: Mapped[],
  keys: (m: Mapped) => (string | undefined)[],
): [string, Mapped[]][] {
  const found = new Map<string, Mapped[]>();
  for (const item of items)
    for (const key of keys(item)) if (key) found.set(key, [...(found.get(key) ?? []), item]);
  return [...found].filter(([, members]) => members.length > 1);
}

function noteTable(items: Mapped[]): Record<string, string[]> {
  const table: Record<string, string[]> = {};
  for (const m of items)
    for (const { code, path, type } of m.notes) {
      const key = [code, path, type].filter(Boolean).join(' ');
      (table[key] ??= []).push(m.shortid);
    }
  return Object.fromEntries(Object.entries(table).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** An entry that exists is never written to, whatever its state. */
function stateOf(m: Mapped, work: Work, taken: Map<string, Document>): State {
  const entry = work.existing.get(m.v1Id);
  if (!entry)
    return taken.has(`s:${m.shortid}`) || taken.has(`u:${m.uuid}`) || taken.has(`i:${m.v1Id}`)
      ? 'conflict'
      : 'to import';
  const events = work.events.get(String(entry._id)) ?? [];
  const importRevision = String(m.revision._id);
  const untouched =
    entry.rev === 0 &&
    events.length <= 1 &&
    String(entry.publishedRevisionId ?? entry.workingRevisionId) === importRevision;
  const complete =
    work.revisionIds.has(importRevision) &&
    events[0]?.action === 'imported' &&
    String(events[0]._id) === String(m.event._id);
  if (!complete && !(untouched && !events.length && work.revisionIds.has(importRevision)))
    return 'incomplete, needs a person';
  if (entry.legacy.sourceHash !== m.entry.legacy.sourceHash)
    return 'source changed, entry left alone';
  if (!untouched) return 'edited since import';
  return 'unchanged';
}

/** Revision, then entry, then event. A stop between two of them is completed by the next run. */
async function write(db: MigrationDb, options: MigrateOptions, work: Work): Promise<void> {
  const after = async (collection: string) => {
    await options.afterWrite?.(collection);
    if (options.signal?.aborted) throw new SafeError('The run was interrupted.', EXIT.interrupted);
  };
  const addEvent = async (m: Mapped) => {
    const event = { ...m.event, at: new Date() };
    const hash = seal(options.signingKey!, event);
    await db.insert('audit_events', { ...event, hash });
    await after('audit_events');
  };
  for (const m of work.ready) {
    const state = work.states.get(m.v1Id);
    if (state === 'unchanged' && !work.events.get(m.entry._id.toHexString())?.length) {
      await addEvent(m);
      work.states.set(m.v1Id, 'completed');
    }
    if (state !== 'to import') continue;
    if (!(await db.insert('revisions', m.revision))) {
      // Left by a run that stopped. It is used only when it is the same, byte for byte.
      const found = await db.byId('revisions', m.revision._id);
      if (!found || !sameDocument(found, m.revision)) {
        work.states.set(m.v1Id, 'conflict');
        continue;
      }
    }
    await after('revisions');
    if (!(await db.insert('entries', m.entry))) {
      work.states.set(m.v1Id, 'conflict');
      continue;
    }
    await after('entries');
    await addEvent(m);
    work.states.set(m.v1Id, 'imported');
  }
}

function sameDocument(a: Document, b: Document): boolean {
  return Buffer.from(BSON.serialize(a)).equals(Buffer.from(BSON.serialize(b)));
}

function summarise(options: MigrateOptions, work: Work, report: Document): number {
  const counts: Record<string, number> = {};
  const attention: Record<string, string[]> = {};
  for (const m of work.ready) {
    const state = work.states.get(m.v1Id)!;
    counts[state] = (counts[state] ?? 0) + 1;
    if (!['imported', 'to import', 'unchanged', 'completed', 'not reached'].includes(state))
      (attention[state] ??= []).push(m.shortid);
  }
  const orphans = [...work.existing.keys()].filter((id) => !work.ready.some((m) => m.v1Id === id));
  report.states = counts;
  report.attention = attention;
  report.importedEntriesWithoutReview = orphans;
  const { print } = options;
  print(
    `Reviews: ${report.reviews} (${report.published} to carry over, ${report.draftsLeftOut} drafts and ${report.listedLeftOut} listed left out, ${report.blocked.length} blocked)`,
  );
  for (const [state, n] of Object.entries(counts)) print(`  ${state}: ${n}`);
  print(`Papers with more than one entry: ${report.duplicatePapers.length}`);
  print(`Score differences: ${report.scoreDifferences.length}`);
  print(`Journals unresolved: ${report.journalsUnresolved.length}`);
  for (const [note, shortids] of Object.entries(report.notes as Record<string, string[]>))
    print(`  ${note}: ${shortids.length}`);
  if (work.missingIndexes.length) print(`Indexes missing: ${work.missingIndexes.join('; ')}`);
  const decide =
    report.blocked.length > 0 ||
    orphans.length > 0 ||
    ['conflict', 'incomplete, needs a person', 'source changed, entry left alone'].some(
      (s) => counts[s],
    );
  report.result = decide
    ? 'finished, and some records need a decision. See "blocked" and "attention" in the report'
    : options.confirm
      ? 'finished'
      : 'dry run finished, nothing written';
  return decide ? EXIT.needsDecision : EXIT.ok;
}
