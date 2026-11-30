import { BSON, type Document } from 'mongodb';

const SECTIONS = new Set(['publication', 'dataset', 'model', 'optimization', 'evaluation']);

const isObject = (value: unknown): value is Document =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Date) &&
  !(value instanceof RegExp) &&
  !Buffer.isBuffer(value) &&
  !('_bsontype' in value);

function numeric(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  if (value instanceof BSON.Long || value instanceof BSON.Decimal128)
    return Number(value.toString());
  return undefined;
}

/**
 * The ratio that the v1 list endpoint returned. It adds every key ending in "done" or "skip" in the
 * five sections, the publication too, and rounds to two places with ties to even. The stored counts
 * are used as they are, so a stale count gives the same stale ratio. A missing section is left out.
 * Null where the endpoint gave null. `failed` where its query would have raised an error.
 */
export function v1ListScore(review: Document): { score: number | null; failed: boolean } {
  let done: number | null = 0;
  let skip: number | null = 0;
  let unknown = false;
  for (const [name, section] of Object.entries(review)) {
    if (!SECTIONS.has(name)) continue;
    if (section === null || section === undefined) {
      unknown = true;
      continue;
    }
    if (!isObject(section)) return { score: null, failed: true };
    for (const [key, value] of Object.entries(section)) {
      const isDone = /done\n?$/i.test(key);
      if (!isDone && !/skip\n?$/i.test(key)) continue;
      const n = numeric(value);
      if (n === undefined) return { score: null, failed: true };
      if (isDone) done = done === null || n === null ? null : done + n;
      else skip = skip === null || n === null ? null : skip + n;
    }
  }
  if (unknown || done === null || skip === null) return { score: null, failed: false };
  if (done + skip === 0) return { score: null, failed: true };
  return { score: roundHalfEven(done / (done + skip)), failed: false };
}

/** toFixed works on the exact value. A tie at two places can only be an odd number of eighths. */
function roundHalfEven(value: number): number {
  const tie = Number.isInteger(value * 8) && !Number.isInteger(value * 4);
  if (!tie) return Number(value.toFixed(2));
  const lower = Math.floor(value * 100);
  return (lower % 2 === 0 ? lower : lower + 1) / 100;
}
