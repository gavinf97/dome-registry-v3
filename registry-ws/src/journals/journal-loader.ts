import type { Model } from 'mongoose';
import type { Journal } from '../models';
import type { JournalList, ListRow } from './journal-list';

/** Written to `listVersion` of a journal an admin added. The loader never touches those rows. */
export const ADMIN_LIST_VERSION = 'admin';
const BATCH = 1000;
const MAX_ROWS = 200_000;

export interface LoadPlan {
  version: string;
  inList: number;
  added: number;
  changed: number;
  same: number;
  /** In the database and no longer in the list. Kept as they are. */
  kept: number;
  /** Added by an admin. Kept as they are. */
  adminRows: number;
}

const listed = (row: ListRow, version: string) => ({
  name: row.name,
  issns: row.issns,
  aliases: row.aliases,
  keys: row.keys,
  kind: row.kind,
  listVersion: version,
});

const sameList = (a: unknown, b: string[]): boolean =>
  Array.isArray(a) && a.length === b.length && b.every((v, i) => v === a[i]);

function differs(row: ListRow, version: string, old: Journal): boolean {
  return (
    old.name !== row.name ||
    old.abbreviation !== row.abbreviation ||
    old.kind !== row.kind ||
    old.listVersion !== version ||
    !sameList(old.issns, row.issns) ||
    !sameList(old.aliases, row.aliases) ||
    !sameList(old.keys, row.keys)
  );
}

/**
 * Brings the journals collection up to the list. Never removes a row, and never changes `active`,
 * `alertMailbox` or a journal an admin added. Running it twice changes nothing the second time.
 */
export async function loadJournals(
  model: Model<Journal>,
  list: JournalList,
  options: { confirm: boolean; maxTimeMs: number },
): Promise<LoadPlan> {
  const existing = new Map<string, Journal>();
  const cursor = model
    .find({})
    .select('name abbreviation issns aliases keys kind listVersion')
    .limit(MAX_ROWS)
    .maxTimeMS(options.maxTimeMs)
    .lean<Journal[]>()
    .cursor({ batchSize: 2000 });
  for await (const row of cursor as AsyncIterable<Journal>) existing.set(String(row._id), row);

  const plan: LoadPlan = {
    version: list.version,
    inList: list.rows.length,
    added: 0,
    changed: 0,
    same: 0,
    kept: 0,
    adminRows: 0,
  };
  const ids = new Set(list.rows.map((r) => r._id));
  for (const [id, row] of existing) {
    if (row.listVersion === ADMIN_LIST_VERSION) plan.adminRows++;
    else if (!ids.has(id)) plan.kept++;
  }

  const writes: ListRow[] = [];
  for (const row of list.rows) {
    const old = existing.get(row._id);
    if (old?.listVersion === ADMIN_LIST_VERSION) continue;
    if (!old) plan.added++;
    else if (differs(row, list.version, old)) plan.changed++;
    else {
      plan.same++;
      continue;
    }
    writes.push(row);
  }
  if (!options.confirm) return plan;

  for (let i = 0; i < writes.length; i += BATCH) {
    await model.bulkWrite(
      writes.slice(i, i + BATCH).map((row) => ({
        updateOne: {
          // The condition stops a row an admin adds during the run from being changed.
          filter: { _id: row._id, listVersion: { $ne: ADMIN_LIST_VERSION } },
          update: {
            $set: {
              ...listed(row, list.version),
              ...(row.abbreviation ? { abbreviation: row.abbreviation } : {}),
            },
            ...(row.abbreviation ? {} : { $unset: { abbreviation: 1 } }),
            $setOnInsert: { active: false },
          },
          upsert: true,
        },
      })) as Parameters<typeof model.bulkWrite>[0],
      { ordered: false },
    );
  }
  return plan;
}
