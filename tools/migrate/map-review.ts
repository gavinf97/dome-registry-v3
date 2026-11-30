import { createHash } from 'node:crypto';
import { BSON, ObjectId, type Document } from 'mongodb';
import { DOME_FIELDS, DOME_SECTIONS, emptyContent } from '../../registry-ws/src/scoring/fields';
import { computeScore } from '../../registry-ws/src/scoring/score';
import type { ImportEvent } from './audit';
import { v1ListScore } from './list-score';
import { normalise, normaliseOrcid } from './normalise';

export const SCHEMA_VERSION = '1.0.0';
export const IMPORT_NOTE = 'Imported from Registry v1. Earlier edits were not recorded.';
/** The longest answer that registry-ws accepts when an entry is sent to review. */
const LONG_ANSWER = 20_000;

/** What the migration noticed. Codes, paths and type names. Never a value. */
export interface Note {
  code: string;
  path?: string;
  type?: string;
}

export interface Owner {
  orcid?: string;
}

export interface Context {
  /** Users by id, with the ORCID only. */
  owners: Map<string, Owner>;
  /** Journal ids by short id, from the mapping file. */
  journals: Map<string, string>;
}

export interface Mapped {
  v1Id: string;
  shortid: string;
  uuid: string;
  isPublic: boolean;
  entry: Document & { _id: ObjectId };
  revision: Document & { _id: ObjectId };
  /** Completed with the time and the seal when it is written. */
  event: Omit<ImportEvent, 'at' | 'hash'>;
  notes: Note[];
  scores: { old: number | null; new: number };
}

export type MapResult =
  | { state: 'ready'; mapped: Mapped }
  | { state: 'blocked'; v1Id: string; shortid: string | null; reasons: string[] };

const ROOT_KEYS = new Set([
  '_id',
  '__v',
  'shortid',
  'uuid',
  'created',
  'updated',
  'public',
  'user',
  'score',
  'isAiGenerated',
  'publication',
  ...DOME_SECTIONS,
  // Known v1 keys that v3 has no place for. They stay in the raw copy.
  'reviewState',
  'update',
  'tags',
]);
const PUBLICATION_TEXT = ['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'pmcid'] as const;
const PUBLICATION_KNOWN = new Set<string>([
  ...PUBLICATION_TEXT,
  'tags',
  'done',
  'skip',
  'updated',
  'created',
  'user',
]);
const REVIEW_STATES = new Set([
  'onReview',
  'published',
  'submitted',
  'accepted',
  'inPreparation',
  'none',
  'undefined',
  'undenfined',
  'approved',
]);

export const sha256Hex = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');

/** The same source always gives the same ids, so a run that stopped half way can be run again. */
export function derivedId(v1Id: string, kind: 'revision' | 'event'): ObjectId {
  return new ObjectId(v1Id.slice(0, 8) + sha256Hex(`dome-v3-import:${kind}:${v1Id}`).slice(0, 16));
}

export function typeName(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (value instanceof Date) return 'date';
  if (typeof value === 'object')
    return String((value as { _bsontype?: string })._bsontype ?? 'object');
  return typeof value;
}

function numberText(n: number): string {
  if (!Number.isFinite(n)) return '';
  return Number.isInteger(n) ? BigInt(n).toString() : String(n);
}

/** Turns any stored value into text. Strings are kept exactly. */
export function toText(value: unknown): { text: string; converted?: string } {
  if (typeof value === 'string') return { text: value };
  if (value === undefined) return { text: '' };
  const converted = typeName(value);
  if (value === null) return { text: '', converted };
  if (typeof value === 'number') return { text: numberText(value), converted };
  if (typeof value === 'boolean') return { text: String(value), converted };
  if (value instanceof Date)
    return { text: Number.isNaN(value.getTime()) ? '' : value.toISOString(), converted };
  if (Array.isArray(value))
    return {
      text: value
        .map((v) => toText(v).text)
        .filter(Boolean)
        .join(', '),
      converted,
    };
  if (value instanceof BSON.Long || value instanceof BSON.Decimal128 || value instanceof ObjectId)
    return { text: value.toString(), converted };
  return { text: BSON.EJSON.stringify(value), converted };
}

function toDate(value: unknown): { date?: Date; converted?: string } {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return { date: value };
  const raw = value instanceof BSON.Long ? value.toNumber() : value;
  if (typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '')) {
    const date = new Date(raw);
    const year = date.getUTCFullYear();
    if (year >= 2000 && year < 2100) return { date, converted: typeName(value) };
  }
  return { converted: typeName(value) };
}

const isSection = (value: unknown): value is Document => typeName(value) === 'object';

export function readReview(raw: Uint8Array): Document {
  return BSON.deserialize(raw, { promoteBuffers: false, bsonRegExp: true });
}

export function mapReview(raw: Uint8Array, context: Context): MapResult {
  const review = readReview(raw);
  const sourceHash = sha256Hex(raw);
  const notes: Note[] = [];
  const note = (code: string, path?: string, type?: string) =>
    void notes.push({ code, ...(path && { path }), ...(type && { type }) });

  const reasons: string[] = [];
  const shortid = typeof review.shortid === 'string' ? review.shortid : '';
  const uuid = typeof review.uuid === 'string' ? review.uuid : '';
  if (!(review._id instanceof ObjectId)) reasons.push('the id is not an ObjectId');
  if (!shortid) reasons.push('no short id');
  if (!uuid) reasons.push('no uuid');
  const v1Id = review._id instanceof ObjectId ? review._id.toHexString() : toText(review._id).text;
  if (reasons.length) return { state: 'blocked', v1Id, shortid: shortid || null, reasons };
  if (!/^[0-9a-z]{4,24}$/.test(shortid)) note('unusual_shortid');

  for (const key of Object.keys(review))
    if (!ROOT_KEYS.has(key)) note('extra_key', safeKey(key), typeName(review[key]));
  if ('reviewState' in review)
    note(
      'review_state_not_carried',
      undefined,
      REVIEW_STATES.has(review.reviewState) ? review.reviewState : 'other',
    );

  // Content
  const content = emptyContent();
  const provenance: Record<string, { source: 'v1_import' }> = {};
  for (const section of DOME_SECTIONS) {
    const stored = review[section];
    if (!isSection(stored)) {
      note('section_unreadable', section, stored === undefined ? 'missing' : typeName(stored));
      continue;
    }
    const fields: readonly string[] = DOME_FIELDS[section];
    for (const field of fields) {
      const path = `${section}/${field}`;
      const { text, converted } = toText(stored[field]);
      if (converted) note('converted_to_text', path, converted);
      if (text.length > LONG_ANSWER) note('longer_than_limit', path);
      content[section][field] = text;
      if (text) provenance[path] = { source: 'v1_import' };
    }
    for (const key of Object.keys(stored))
      if (!fields.includes(key) && key !== 'done' && key !== 'skip')
        note('extra_key', `${section}/${safeKey(key)}`, typeName(stored[key]));
  }

  // Publication
  const stored = isSection(review.publication) ? review.publication : {};
  if (stored !== review.publication)
    note('section_unreadable', 'publication', typeName(review.publication));
  const text = {} as Record<(typeof PUBLICATION_TEXT)[number], string>;
  for (const field of PUBLICATION_TEXT) {
    const result = toText(stored[field]);
    text[field] = result.text;
    if (result.converted) note('converted_to_text', `publication/${field}`, result.converted);
  }
  for (const key of Object.keys(stored))
    if (!PUBLICATION_KNOWN.has(key))
      note('extra_key', `publication/${safeKey(key)}`, typeName(stored[key]));
  const tags = [
    ...new Set([
      ...tagList(stored.tags, 'publication/tags', note),
      ...tagList(review.tags, 'tags', note),
    ]),
  ];
  const normalised = normalise(text);
  for (const id of ['doi', 'pmid', 'pmcid'] as const) {
    if (text[id].trim() && !normalised[id]) note('identifier_not_recognised', `publication/${id}`);
    else if (normalised[id] && normalised[id] !== text[id])
      note('identifier_text_differs', `publication/${id}`);
  }
  if (!normalised.doi && !normalised.pmid && !normalised.pmcid) note('no_identifier');

  // Dates
  const fallback = (review._id as ObjectId).getTimestamp();
  const dates = { created: fallback, updated: fallback };
  for (const key of ['created', 'updated'] as const) {
    const { date, converted } = toDate(review[key]);
    dates[key] = date ?? (key === 'updated' ? dates.created : fallback);
    if (!date) note('date_missing', key, converted);
    else if (converted) note('date_converted', key, converted);
  }

  // Flags. Only a stored true publishes an entry.
  const isPublic = review.public === true;
  if (typeof review.public !== 'boolean')
    note('public_not_boolean', 'public', typeName(review.public));
  let isAiGenerated: boolean | null = null;
  if (typeof review.isAiGenerated === 'boolean') isAiGenerated = review.isAiGenerated;
  else if (review.isAiGenerated !== undefined && review.isAiGenerated !== null)
    note('ai_flag_not_boolean', 'isAiGenerated', typeName(review.isAiGenerated));

  // Owner. The ORCID is the only thing kept about a person.
  const ownerOrcid = ownerOrcidOf(review.user, context, note);

  // Scores
  const score = computeScore(content);
  const old =
    typeof review.score === 'number' && Number.isFinite(review.score) ? review.score : null;
  if (old === null) note('old_score_missing', 'score', typeName(review.score));
  const list = v1ListScore(review);
  if (list.failed) note('old_list_score_failed');

  const journalId = context.journals.get(shortid) ?? null;
  if (journalId === null) note('journal_unresolved');

  const entryId = review._id as ObjectId;
  const revisionId = derivedId(v1Id, 'revision');
  const entry: Mapped['entry'] = {
    _id: entryId,
    shortid,
    uuid,
    ownerId: null,
    journalId,
    journalSource: journalId === null ? 'none' : 'import',
    publishedRevisionId: isPublic ? revisionId : null,
    workingRevisionId: isPublic ? null : revisionId,
    publishedVersions: isPublic ? 1 : 0,
    locked: false,
    isAiGenerated,
    normalised,
    legacy: {
      v1Id,
      sourceHash,
      ...(ownerOrcid && { ownerOrcid }),
      ...(text.journal && { journalText: text.journal }),
      score: old,
      listScore: list.score,
      created: dates.created,
      updated: dates.updated,
    },
    rev: 0,
    createdAt: dates.created,
    updatedAt: dates.updated,
  };
  const revision: Mapped['revision'] = {
    _id: revisionId,
    entryId,
    state: isPublic ? 'published' : 'draft',
    ...(isPublic && { versionNumber: 1 }),
    schemaVersion: SCHEMA_VERSION,
    publication: { ...text, tags },
    content,
    provenance,
    score: { version: score.version, total: score.total, max: score.max },
    changeNote: isPublic ? IMPORT_NOTE : '',
    createdBy: null,
    createdAt: dates.created,
    updatedAt: dates.updated,
    ...(isPublic && { publishedAt: dates.updated }),
    rev: 0,
  };
  const event: Mapped['event'] = {
    _id: derivedId(v1Id, 'event'),
    stream: entryId.toHexString(),
    seq: 1,
    actorId: null,
    actorRole: 'system',
    action: 'imported',
    revisionId,
    changedFields: [],
    reason: IMPORT_NOTE,
    scoreAfter: score.total,
    detail: { source: 'registry-v1', sourceHash },
    isPublic,
    previousHash: '',
  };
  return {
    state: 'ready',
    mapped: {
      v1Id,
      shortid,
      uuid,
      isPublic,
      entry,
      revision,
      event,
      notes,
      scores: { old, new: score.total },
    },
  };
}

/** A key could hold anything a person typed, so only ordinary names are repeated in a report. */
function safeKey(key: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(key) ? key : '(unusual key)';
}

type AddNote = (code: string, path?: string, type?: string) => void;

function tagList(value: unknown, path: string, note: AddNote): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) note('converted_to_text', path, typeName(value));
  return (Array.isArray(value) ? value : [value]).flatMap((tag) => {
    const { text, converted } = toText(tag);
    if (converted && Array.isArray(value)) note('converted_to_text', path, converted);
    return text.trim() ? [text] : [];
  });
}

function ownerOrcidOf(user: unknown, { owners }: Context, note: AddNote): string | undefined {
  let id = user;
  if (isSection(id)) {
    note('owner_embedded', 'user');
    id = id._id;
  }
  if (id === undefined || id === null) {
    note('owner_missing', 'user', typeName(user));
    return undefined;
  }
  const hex = id instanceof ObjectId ? id.toHexString() : toText(id).text;
  if (!(id instanceof ObjectId)) note('owner_id_not_objectid', 'user', typeName(id));
  const owner = owners.get(hex);
  if (!owner) {
    note('owner_not_found', 'user');
    return undefined;
  }
  if (!owner.orcid) {
    note('owner_without_orcid', 'user');
    return undefined;
  }
  const orcid = normaliseOrcid(owner.orcid);
  if (!orcid) note('owner_orcid_invalid', 'user');
  return orcid;
}
