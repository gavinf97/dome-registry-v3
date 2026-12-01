import type { Entry, Revision } from '../models';
import { computeScore } from '../scoring/score';
import { DOME_FIELDS, DOME_SECTIONS, DomeSection } from '../scoring/fields';

export const SCHEMA_VERSION = '1.0.0';

interface EjsonId {
  $oid: string;
}
interface EjsonDate {
  $date: string;
}

export interface SchemaDocument {
  'x-dome-schema-version': string;
  _id: EjsonId;
  uuid: string;
  shortid: string;
  update: number;
  score: number;
  reviewState: string;
  public: boolean;
  isAiGenerated: boolean | null;
  tags: string[];
  created: EjsonDate;
  updated: EjsonDate;
  publication: Record<string, unknown>;
  dataset: Record<string, unknown>;
  optimization: Record<string, unknown>;
  model: Record<string, unknown>;
  evaluation: Record<string, unknown>;
}

export type SchemaEntry = Pick<
  Entry,
  '_id' | 'uuid' | 'shortid' | 'isAiGenerated' | 'createdAt' | 'withdrawn' | 'legacy'
>;
export type SchemaRevision = Pick<
  Revision,
  'state' | 'versionNumber' | 'publication' | 'content' | 'publishedAt' | 'updatedAt'
>;

const ejsonDate = (date: Date): EjsonDate => ({ $date: date.toISOString() });
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The stored tags as a list of strings, whatever an import left there. */
function tags(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((t): t is string => typeof t === 'string') : [];
}

const PUBLICATION_TEXT = ['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'pmcid'] as const;

/** Old rows hold `changes_requested`, which is a draft now. */
function reviewState(entry: SchemaEntry, { state }: SchemaRevision): string {
  if (entry.withdrawn) return 'removed';
  return state === 'changes_requested' ? 'draft' : state;
}

/**
 * The form of an entry that DOME schema v1.0.0 describes. The schema allows a `user` id and this
 * leaves it out, because the document is public.
 */
export function toSchemaDocument(entry: SchemaEntry, revision: SchemaRevision): SchemaDocument {
  const score = computeScore(revision.content);
  const publication = Object.fromEntries(
    PUBLICATION_TEXT.map((k) => [k, text(revision.publication[k])]),
  );
  const done = PUBLICATION_TEXT.filter((k) => publication[k]?.trim()).length;
  const section = (name: DomeSection): Record<string, unknown> => ({
    ...Object.fromEntries(DOME_FIELDS[name].map((f) => [f, text(revision.content[name]?.[f])])),
    ...score.sections[name],
  });
  const sections = Object.fromEntries(DOME_SECTIONS.map((s) => [s, section(s)])) as Record<
    DomeSection,
    Record<string, unknown>
  >;
  return {
    'x-dome-schema-version': SCHEMA_VERSION,
    _id: { $oid: String(entry._id) },
    uuid: entry.uuid,
    shortid: entry.shortid,
    update: Math.max(0, (revision.versionNumber ?? 1) - 1),
    score: score.total,
    reviewState: reviewState(entry, revision),
    public: Boolean(revision.versionNumber) && !entry.withdrawn,
    isAiGenerated: entry.isAiGenerated,
    tags: tags(revision.publication.tags),
    created: ejsonDate(entry.legacy?.created ?? entry.createdAt),
    updated: ejsonDate(revision.publishedAt ?? revision.updatedAt),
    publication: {
      ...publication,
      tags: tags(revision.publication.tags),
      done,
      skip: PUBLICATION_TEXT.length - done,
    },
    ...sections,
  };
}
