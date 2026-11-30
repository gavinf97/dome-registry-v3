import { randomUUID } from 'node:crypto';
import { BSON, type Document } from 'mongodb';
import { SafeError, TARGET_DATABASE } from '../clone/names';
import { writeReport } from '../clone/report';
import type { ServerAddress } from '../clone/uri-file';
import { computeScore } from '../../registry-ws/src/scoring/score';
import { chainIntact } from './audit';
import { openMigrationDb } from './database';
import { mapReview } from './map-review';
import { schemaChecker, toSchemaDocument } from './schema-document';

export interface VerifyOptions {
  address: ServerAddress;
  remoteApproved: boolean;
  signingKey?: string;
  /** The same list as the import. Reviews that are not public are always left out. */
  exclude?: Set<string>;
  print: (line: string) => void;
  reportDirectory?: string;
}

/** Reads only. Checks the migrated collections against the raw copy. */
export async function runVerify(options: VerifyOptions): Promise<number> {
  const db = await openMigrationDb(options.address, 'read', options.remoteApproved);
  const failures: { check: string; shortid?: string; detail?: string }[] = [];
  const fail = (check: string, shortid?: string, detail?: string) =>
    void failures.push({ check, ...(shortid && { shortid }), ...(detail && { detail }) });
  const counts: Record<string, number> = {};
  try {
    const collections = await db.collections();
    for (const name of ['reviews', 'users', 'entries', 'revisions', 'audit_events'])
      if (!collections.includes(name))
        throw new SafeError(`${TARGET_DATABASE} has no ${name} collection.`);
    const context = { owners: await db.owners(), journals: new Map<string, string>() };
    const entries = await db.all('entries');
    const revisions = await db.all('revisions');
    const events = Map.groupBy(
      (await db.all('audit_events')).sort((a, b) => a.seq - b.seq),
      (e) => e.stream as string,
    );
    const byShortid = Map.groupBy(entries, (e) => e.shortid as string);
    const revisionById = new Map(revisions.map((r) => [String(r._id), r]));
    const reviewIds = new Set<string>();
    const check = schemaChecker();

    let reviews = 0;
    let leftOut = 0;
    for await (const raw of db.rawReviews()) {
      reviews += 1;
      const result = mapReview(raw, context);
      if (result.state === 'blocked') {
        fail(
          'a review could not be imported',
          result.shortid ?? undefined,
          result.reasons.join(', '),
        );
        continue;
      }
      const m = result.mapped;
      if (!m.isPublic || options.exclude?.has(m.shortid)) {
        leftOut += 1;
        if (byShortid.has(m.shortid)) fail('a review that is left out was imported', m.shortid);
        continue;
      }
      reviewIds.add(m.v1Id);
      const found = byShortid.get(m.shortid) ?? [];
      if (found.length !== 1) {
        fail('the short id does not lead to exactly one entry', m.shortid, `${found.length} found`);
        continue;
      }
      const entry = found[0]!;
      if (entry.legacy?.v1Id !== m.v1Id) fail('the short id leads to another record', m.shortid);
      if (entry.uuid !== m.uuid) fail('the uuid differs', m.shortid);
      if (entry.legacy?.sourceHash !== m.entry.legacy.sourceHash)
        fail('the raw record changed after the import', m.shortid);
      for (const key of ['score', 'listScore'])
        if (entry.legacy?.[key] !== m.entry.legacy[key]) fail(`legacy ${key} differs`, m.shortid);
      const imported = revisionById.get(String(m.revision._id));
      if (!imported) fail('the imported revision is missing', m.shortid);
      else if (!same(stripHidden(imported), m.revision))
        fail('the imported version was altered', m.shortid);
      if (!entry.publishedRevisionId && !entry.purgedAt)
        fail('a public review has no published version', m.shortid);
    }

    for (const entry of entries) {
      const shortid = entry.shortid as string;
      for (const pointer of ['publishedRevisionId', 'workingRevisionId']) {
        if (!entry[pointer]) continue;
        const revision = revisionById.get(String(entry[pointer]));
        if (!revision || String(revision.entryId) !== String(entry._id)) {
          fail(`${pointer} does not lead to a revision of the entry`, shortid);
          continue;
        }
        if (revision.score.total !== computeScore(revision.content).total)
          fail('the stored score is wrong', shortid);
        if (pointer === 'workingRevisionId') continue;
        if (revision.state !== 'published')
          fail('the published revision has another state', shortid);
        for (const path of check(toSchemaDocument(entry, revision)))
          fail('does not follow schema v1.0.0', shortid, path);
      }
      if (!entry.publishedRevisionId && !entry.workingRevisionId && entry.rev === 0)
        fail('the entry has no revision', shortid);
      const chain = events.get(String(entry._id)) ?? [];
      if (entry.legacy && chain[0]?.action !== 'imported')
        fail('the import event is missing', shortid);
      if (!chainIntact(options.signingKey, chain)) fail('the audit chain does not verify', shortid);
      if (entry.legacy && !reviewIds.has(entry.legacy.v1Id))
        fail('an imported entry has no review', shortid);
    }

    // Author lists and answers are published text and may name people. Nothing else should.
    const personal = (await db.personalStrings())
      .filter((text) => text.includes('@') || text.trim().length >= 5)
      .map((text) => new RegExp(`(?<![a-z0-9])${escape(text.trim())}(?![a-z0-9])`, 'i'));
    for (const document of [
      ...entries.map(({ legacy, ...rest }) => ({
        ...rest,
        legacy: { ...legacy, journalText: '' },
      })),
      ...revisions.map(({ publication: _p, content: _c, ...rest }) => rest),
      ...[...events.values()].flat(),
    ]) {
      const text = BSON.EJSON.stringify(document);
      if (personal.some((pattern) => pattern.test(text)))
        fail('a name or address from users was carried over');
    }

    const imported = entries.filter((e) => e.legacy?.v1Id).length;
    Object.assign(counts, {
      reviews,
      leftOut,
      importedEntries: imported,
      newEntries: entries.length - imported,
      published: entries.filter((e) => e.publishedRevisionId).length,
      revisions: revisions.length,
      streams: events.size,
    });
    if (reviews - leftOut !== imported)
      fail(
        'the number of reviews and imported entries differ',
        undefined,
        `${reviews - leftOut} and ${imported}`,
      );
    if (collections.includes('accounts'))
      options.print('An accounts collection is present. The migration does not write it.');
  } finally {
    await db.close();
  }
  for (const [name, n] of Object.entries(counts)) options.print(`${name}: ${n}`);
  if (!options.signingKey)
    options.print('No signing key given. Only the links of the audit chain were checked.');
  const table = Map.groupBy(failures, (f) => f.check);
  for (const [check, list] of table) options.print(`FAILED: ${check} (${list.length})`);
  const report = {
    runId: randomUUID(),
    database: TARGET_DATABASE,
    at: new Date().toISOString(),
    counts,
    failures,
  };
  options.print(failures.length ? 'Result: verification failed.' : 'Result: verified.');
  options.print(`Report: ${writeReport('verify', report, options.reportDirectory)}`);
  return failures.length ? 1 : 0;
}

const escape = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const same = (a: Document, b: Document) =>
  Buffer.from(BSON.serialize(a)).equals(Buffer.from(BSON.serialize(b)));

/** A hidden or superseded version keeps its content, so those two changes are expected. */
function stripHidden(revision: Document): Document {
  const { hidden: _hidden, ...rest } = revision;
  return rest.state === 'superseded' ? { ...rest, state: 'published' } : rest;
}
