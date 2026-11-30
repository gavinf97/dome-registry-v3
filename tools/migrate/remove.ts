import { randomUUID } from 'node:crypto';
import { BSON, type Document } from 'mongodb';
import { takeLock } from '../clone/lock';
import { describeError, SafeError, TARGET_DATABASE } from '../clone/names';
import { writeReport } from '../clone/report';
import type { ServerAddress } from '../clone/uri-file';
import { openMigrationDb, type MigrationDb } from './database';
import { mapReview, type Mapped } from './map-review';
import { EXIT } from './run';

export interface RemoveOptions {
  address: ServerAddress;
  confirm: boolean;
  remoteApproved: boolean;
  /** Short ids to leave out, besides every review that is not public. */
  exclude: Set<string>;
  print: (line: string) => void;
  askPerson: () => Promise<void>;
  signal?: AbortSignal;
  reportDirectory?: string;
  lockDirectory?: string;
  /** Tests use this to stop between two deletes. */
  afterDelete?: (collection: string) => Promise<void>;
}

/**
 * Takes out the imported copies of reviews that are left out: the entry, its one revision and its
 * one event. Only copies nobody has touched since the import. The raw copy is never written to, so
 * a removed entry can be imported again. Documents are saved to the reports folder first.
 */
export async function runRemove(options: RemoveOptions): Promise<number> {
  const release = takeLock('migrate', options.lockDirectory);
  const report: Document = {
    runId: randomUUID(),
    mode: options.confirm ? 'remove' : 'dry run',
    database: TARGET_DATABASE,
    startedAt: new Date().toISOString(),
    result: 'not finished',
    problems: [],
  };
  let db: MigrationDb | undefined;
  let code: number = EXIT.refused;
  try {
    db = await openMigrationDb(options.address, 'read', options.remoteApproved);
    const { targets, kept, backup, unknown } = await survey(db, options.exclude);
    await db.close();
    db = undefined;
    Object.assign(report, {
      drafts: targets.filter((m) => !m.isPublic).length,
      listed: targets.filter((m) => m.isPublic).length,
      kept,
      unknown,
      shortids: targets.map((m) => m.shortid),
    });
    options.print(`Drafts to remove: ${report.drafts}`);
    options.print(`Listed entries to remove: ${report.listed}`);
    options.print(`Kept because someone has worked on them: ${kept.length}`);
    if (unknown.length)
      throw new SafeError(`The list holds ${unknown.length} short ids with no review.`);
    if (options.confirm && targets.length) {
      await options.askPerson();
      const path = writeReport('remove-backup', BSON.EJSON.serialize(backup), options.reportDirectory);
      options.print(`Backup: ${path}`);
      db = await openMigrationDb(options.address, 'remove', options.remoteApproved);
      report.removed = await removeAll(db, targets, options);
      options.print(`Removed: ${report.removed}`);
    }
    report.result = options.confirm ? 'finished' : 'dry run finished, nothing removed';
    code = kept.length ? EXIT.needsDecision : EXIT.ok;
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
  options.print(`Report: ${writeReport('remove', report, options.reportDirectory)}`);
  return code;
}

async function survey(db: MigrationDb, exclude: Set<string>) {
  const context = { owners: await db.owners(), journals: new Map<string, string>() };
  const leftOut: Mapped[] = [];
  const seen = new Set<string>();
  for await (const raw of db.rawReviews()) {
    const result = mapReview(raw, context);
    if (result.state === 'blocked') continue;
    seen.add(result.mapped.shortid);
    if (!result.mapped.isPublic || exclude.has(result.mapped.shortid)) leftOut.push(result.mapped);
  }
  const entries = new Map((await db.all('entries')).map((e) => [String(e._id), e]));
  const revisions = Map.groupBy(await db.all('revisions'), (r) => String(r.entryId));
  const events = Map.groupBy(await db.all('audit_events'), (e) => String(e.stream));

  const targets: Mapped[] = [];
  const kept: string[] = [];
  const backup: Document[] = [];
  for (const m of leftOut) {
    const id = m.entry._id.toHexString();
    const entry = entries.get(id);
    const itsRevisions = revisions.get(id) ?? [];
    const itsEvents = events.get(id) ?? [];
    if (!entry && !itsRevisions.length && !itsEvents.length) continue;
    // A stopped run may have taken the entry already, so it may be missing. Nothing may be extra.
    const untouched =
      (!entry ||
        (entry.rev === 0 &&
          entry.shortid === m.shortid &&
          entry.legacy?.v1Id === m.v1Id &&
          entry.ownerId === null &&
          String(entry.publishedRevisionId ?? entry.workingRevisionId) ===
            String(m.revision._id))) &&
      itsRevisions.every((r) => r._id.equals(m.revision._id) && r.rev === 0) &&
      itsEvents.every((e) => e._id.equals(m.event._id) && e.action === 'imported');
    if (!untouched) {
      kept.push(m.shortid);
      continue;
    }
    targets.push(m);
    backup.push({ entry: entry ?? null, revisions: itsRevisions, events: itsEvents });
  }
  return { targets, kept, backup, unknown: [...exclude].filter((id) => !seen.has(id)) };
}

/** The entry goes first, so the site never shows one without its revision. */
async function removeAll(db: MigrationDb, targets: Mapped[], options: RemoveOptions) {
  let removed = 0;
  for (const m of targets) {
    for (const [collection, filter] of [
      ['entries', { _id: m.entry._id, rev: 0 }],
      ['revisions', { _id: m.revision._id, rev: 0 }],
      ['audit_events', { _id: m.event._id, stream: m.event.stream, seq: 1 }],
    ] as const) {
      await db.remove(collection, filter);
      if (collection === 'entries' && (await db.byId('entries', m.entry._id)))
        throw new SafeError(`${m.shortid} changed while the command ran. It was left alone.`);
      await options.afterDelete?.(collection);
      if (options.signal?.aborted) throw new SafeError('The run was interrupted.', EXIT.interrupted);
    }
    removed += 1;
  }
  return removed;
}
