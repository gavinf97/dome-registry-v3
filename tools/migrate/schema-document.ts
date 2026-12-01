import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Document } from 'mongodb';
import { DOME_FIELDS, DOME_SECTIONS } from '../../registry-ws/src/scoring/fields';
import { computeScore } from '../../registry-ws/src/scoring/score';

const SCHEMA = join(__dirname, '../../schema/vendor/v1.0.0/dome-registry-schema.json');
const PUBLICATION_TEXT = ['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'pmcid'];

/** Old rows hold `changes_requested`, which is a draft now. */
function reviewState(entry: Document, { state }: Document): string {
  if (entry.withdrawn) return 'removed';
  return state === 'changes_requested' ? 'draft' : state;
}

/** The same form as registry-ws/src/schema-document. verify.test.ts compares both when it is present. */
export function toSchemaDocument(entry: Document, revision: Document): Document {
  const score = computeScore(revision.content);
  const publication = Object.fromEntries(
    PUBLICATION_TEXT.map((k) => [k, revision.publication[k] ?? '']),
  );
  const done = PUBLICATION_TEXT.filter((k) => publication[k].trim()).length;
  const tags = revision.publication.tags ?? [];
  return {
    'x-dome-schema-version': '1.0.0',
    _id: { $oid: String(entry._id) },
    uuid: entry.uuid,
    shortid: entry.shortid,
    update: Math.max(0, (revision.versionNumber ?? 1) - 1),
    score: score.total,
    reviewState: reviewState(entry, revision),
    public: Boolean(revision.versionNumber) && !entry.withdrawn,
    isAiGenerated: entry.isAiGenerated,
    tags,
    created: { $date: (entry.legacy?.created ?? entry.createdAt).toISOString() },
    updated: { $date: (revision.publishedAt ?? revision.updatedAt).toISOString() },
    publication: { ...publication, tags, done, skip: PUBLICATION_TEXT.length - done },
    ...Object.fromEntries(
      DOME_SECTIONS.map((s) => [
        s,
        {
          ...Object.fromEntries(DOME_FIELDS[s].map((f) => [f, revision.content[s]?.[f] ?? ''])),
          ...score.sections[s],
        },
      ]),
    ),
  };
}

/** Returns the paths that do not follow the schema. Never a value. */
export function schemaChecker(): (document: Document) => string[] {
  const ajv = new Ajv({
    allErrors: true,
    strict: false,
    formats: {
      uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      'date-time': (text: string) =>
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(text) && !Number.isNaN(Date.parse(text)),
    },
  });
  const validate = ajv.compile(JSON.parse(readFileSync(SCHEMA, 'utf8')));
  return (document) =>
    validate(document) ? [] : (validate.errors ?? []).map((e) => `${e.instancePath} ${e.keyword}`);
}
