import { createHash } from 'node:crypto';
import { BSON, type Document } from 'mongodb';

const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

/** Options that can be created again as they are. */
const COLLECTION_OPTIONS = new Set([
  'validator',
  'validationLevel',
  'validationAction',
  'collation',
]);
/** Server bookkeeping that holds no Registry data. Left out of the copy and reported. */
const SKIPPED_SYSTEM = new Set(['system.profile']);

const INDEX_OPTIONS = new Set([
  'key',
  'name',
  'unique',
  'sparse',
  'background',
  'partialFilterExpression',
  'collation',
  'weights',
  'default_language',
  'language_override',
  'textIndexVersion',
  '2dsphereIndexVersion',
  'bits',
  'min',
  'max',
  'bucketSize',
  'wildcardProjection',
  'v',
  'ns',
]);

export interface PlannedIndex {
  name: string;
  keys: string[];
  options: string[];
  /** Why it cannot be made again, or null. */
  problem: string | null;
  spec: Document;
}

export interface PlannedCollection {
  name: string;
  options: Document;
  indexes: PlannedIndex[];
}

export interface Plan {
  collections: PlannedCollection[];
  skipped: string[];
  /** Any entry here stops the copy before it starts. */
  refused: string[];
}

export function planIndex(spec: Document): PlannedIndex {
  const { v: _v, ns: _ns, ...rest } = spec;
  const keys = Object.keys(spec.key as Document);
  const unknown = Object.keys(spec).filter((option) => !INDEX_OPTIONS.has(option));
  let problem: string | null = null;
  if (unknown.includes('expireAfterSeconds'))
    problem = 'it would delete documents from the copy after a time';
  else if (unknown.length) problem = `unknown options: ${unknown.join(', ')}`;
  else if (keys.some((key) => /^\d+$/.test(key))) problem = 'its key order cannot be kept';
  return {
    name: String(spec.name),
    keys: keys.map((key) => `${key}: ${String((spec.key as Document)[key])}`),
    options: Object.keys(rest).filter((option) => option !== 'key' && option !== 'name'),
    problem,
    spec: rest,
  };
}

/** Sorts collections into copy, skip and refuse. Reads no document. */
export async function makePlan(reader: {
  listCollections(): Promise<Document[]>;
  listIndexes(collection: string): Promise<Document[]>;
}): Promise<Plan> {
  const plan: Plan = { collections: [], skipped: [], refused: [] };
  const found = await reader.listCollections();
  for (const info of found.sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1))) {
    const name = String(info.name);
    const options = (info.options ?? {}) as Document;
    const odd = Object.keys(options).filter((option) => !COLLECTION_OPTIONS.has(option));
    if (SKIPPED_SYSTEM.has(name)) plan.skipped.push(`${name}: server profile data`);
    else if (info.type !== 'collection') plan.refused.push(`${name}: ${String(info.type)}`);
    else if (name.startsWith('system.')) plan.refused.push(`${name}: system collection`);
    else if (odd.length) plan.refused.push(`${name}: options ${odd.join(', ')}`);
    else {
      const indexes = await reader.listIndexes(name);
      if (!indexes.some((index) => index.name === '_id_'))
        plan.refused.push(`${name}: no _id index`);
      plan.collections.push({
        name,
        options,
        indexes: indexes.filter((index) => index.name !== '_id_').map(planIndex),
      });
    }
  }
  return plan;
}

/** Equal when two databases have the same collections, options and indexes. */
export function planDigest(
  plan: Plan,
  include: (collection: string, index: string) => boolean = () => true,
): string {
  return sha(
    plan.refused.join('\n') +
      plan.collections
        .map(({ name, options, indexes }) =>
          [
            name,
            sha(BSON.serialize(options)),
            ...indexes
              .filter((index) => include(name, index.name))
              .map(({ spec }) => `${String(spec.name)} ${sha(BSON.serialize(spec))}`)
              .sort(),
          ].join('\n'),
        )
        .join('\n\n'),
  );
}

/** What one full read of a collection saw. Holds hashes and counts, and no content. */
export class Fingerprint {
  docs = 0;
  bytes = 0;
  readonly seen = new Map<string, number>();

  add(bytes: Uint8Array): string {
    const hash = sha(bytes);
    this.docs += 1;
    this.bytes += bytes.length;
    this.seen.set(hash, (this.seen.get(hash) ?? 0) + 1);
    return hash;
  }

  get digest(): string {
    return sha(
      [...this.seen]
        .map(([hash, n]) => `${hash} ${n}`)
        .sort()
        .join('\n'),
    );
  }

  /** Documents in this reading that the other does not have. A changed document counts once in each. */
  missingFrom(other: Fingerprint): number {
    let missing = 0;
    for (const [hash, n] of this.seen) missing += Math.max(0, n - (other.seen.get(hash) ?? 0));
    return missing;
  }
}

export async function fingerprint(documents: AsyncIterable<Uint8Array>): Promise<Fingerprint> {
  const result = new Fingerprint();
  for await (const bytes of documents) result.add(bytes);
  return result;
}
