import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Types } from 'mongoose';
import type { AnswerProvenance, Publication } from '../models';
import { emptyContent } from '../scoring/fields';
import { LIMITS } from './limits';
import { SCHEMA_PATH, SchemaValidator } from './schema-validator';
import { SubmissionInput, submissionProblems } from './submission-rules';
import { SchemaEntry, SchemaRevision, toSchemaDocument } from './to-schema-document';

const entry: SchemaEntry = {
  _id: new Types.ObjectId('65a000000000000000000001'),
  uuid: 'a1b2c3d4-e5f6-4890-abcd-ef1234567890',
  shortid: 'ex4mpl3abc',
  isAiGenerated: null,
  createdAt: new Date('2025-01-02T03:04:05Z'),
};
const publication: Publication = {
  title: 'A model',
  authors: 'Example A',
  journal: 'Example Journal',
  year: '2024',
  doi: '10.1000/example',
  pmid: '',
  pmcid: '',
  tags: ['protein'],
};
const content = emptyContent();
content.dataset.provenance = 'UniProt';
content.model.availability = 'No';
const revision: SchemaRevision = {
  state: 'published',
  versionNumber: 2,
  publication,
  content,
  publishedAt: new Date('2026-01-02T03:04:05Z'),
  updatedAt: new Date('2026-01-01T03:04:05Z'),
};
const validator = new SchemaValidator();

describe('toSchemaDocument', () => {
  const doc = toSchemaDocument(entry, revision);

  it('validates against the vendored schema', () => {
    expect(validator.problems(doc)).toEqual([]);
  });

  it('uses extended JSON for the id and the dates', () => {
    expect(doc._id).toEqual({ $oid: '65a000000000000000000001' });
    expect(doc.created).toEqual({ $date: '2025-01-02T03:04:05.000Z' });
    expect(doc.updated).toEqual({ $date: '2026-01-02T03:04:05.000Z' });
  });

  it('counts the score again and leaves out the account', () => {
    expect(doc.score).toBe(2);
    expect(doc.dataset).toMatchObject({ provenance: 'UniProt', splits: '', done: 1, skip: 3 });
    expect(doc.update).toBe(1);
    expect(doc).not.toHaveProperty('user');
  });

  it('marks a withdrawn entry as not public and keeps the original date of an import', () => {
    const created = new Date('2022-01-01T00:00:00Z');
    const withdrawn = toSchemaDocument(
      {
        ...entry,
        withdrawn: { by: new Types.ObjectId(), at: new Date(), reason: 'x' },
        legacy: { v1Id: '1', sourceHash: 'h', created },
      },
      revision,
    );
    expect(withdrawn).toMatchObject({ public: false, reviewState: 'withdrawn' });
    expect(withdrawn.created.$date).toBe(created.toISOString());
    expect(validator.problems(withdrawn)).toEqual([]);
  });

  it('survives an import with missing parts', () => {
    const doc = toSchemaDocument(entry, {
      ...revision,
      publication: {} as Publication,
      content: {} as typeof content,
    });
    expect(validator.problems(doc)).toEqual([]);
  });
});

describe('SchemaValidator', () => {
  it('reads the file that Docker copies beside the service', () => {
    expect(SCHEMA_PATH).toMatch(/\/schema\/vendor\/v1\.0\.0\/dome-registry-schema\.json$/);
    expect(join('/app/registry-ws/dist/schema-document', '../../../schema')).toBe('/app/schema');
  });

  it('accepts the published example', () => {
    const path = join(SCHEMA_PATH, '../dome-registry-entry-example.json');
    expect(validator.problems(JSON.parse(readFileSync(path, 'utf8')))).toEqual([]);
  });

  it('reports the path of each fault', () => {
    const paths = validator
      .problems({
        ...toSchemaDocument(entry, revision),
        score: 22,
        uuid: 'not-a-uuid',
        created: { $date: 'yesterday' },
      })
      .map((p) => p.path);
    expect(paths.sort()).toEqual(['created/$date', 'score', 'uuid']);
    expect(validator.problems({})).not.toEqual([]);
  });
});

describe('submission rules', () => {
  const base: SubmissionInput = {
    publication,
    content,
    details: {},
    provenance: {},
    changeNote: '',
    publishedVersions: 0,
  };
  const paths = (over: Partial<SubmissionInput>): string[] =>
    submissionProblems({ ...base, ...over }).map((p) => p.path);
  const pub = (over: Partial<Publication>): Partial<SubmissionInput> => ({
    publication: { ...publication, ...over },
  });

  it('accepts a complete entry', () => expect(paths({})).toEqual([]));

  it.each([
    ['title', pub({ title: '  ' }), 'publication/title'],
    ['year', pub({ year: '' }), 'publication/year'],
    ['year in words', pub({ year: 'in press' }), 'publication/year'],
    ['year far off', pub({ year: '3024' }), 'publication/year'],
    ['no identifier', pub({ doi: '' }), 'publication/doi'],
    ['bad DOI', pub({ doi: 'doi.org/example' }), 'publication/doi'],
    ['no answers', { content: emptyContent() }, 'content'],
    ['long title', pub({ title: 'x'.repeat(LIMITS.title + 1) }), 'publication/title'],
    ['many tags', pub({ tags: Array<string>(LIMITS.tags + 1).fill('t') }), 'publication/tags'],
    ['long note', { changeNote: 'x'.repeat(LIMITS.changeNote + 1) }, 'changeNote'],
    ['no note on a new version', { publishedVersions: 1 }, 'changeNote'],
    [
      'long answer',
      { content: { ...content, dataset: { provenance: 'x'.repeat(LIMITS.answer + 1) } } },
      'dataset/provenance',
    ],
  ] as [string, Partial<SubmissionInput>, string][])('refuses: %s', (_, over, path) => {
    expect(paths(over)).toEqual([path]);
  });

  it('accepts a PMID or a reason in place of a DOI', () => {
    expect(paths(pub({ doi: '', pmid: '12345' }))).toEqual([]);
    expect(paths({ ...pub({ doi: '' }), changeNote: 'A conference paper with no DOI' })).toEqual(
      [],
    );
  });

  it.each(['copilot', 'agent_skill'] as const)('needs a person to accept a %s answer', (source) => {
    const answer = (p: Partial<AnswerProvenance>): Partial<SubmissionInput> => ({
      provenance: { 'dataset/provenance': { source, ...p } },
    });
    expect(paths(answer({}))).toEqual(['dataset/provenance']);
    expect(paths(answer({ acceptedBy: new Types.ObjectId() }))).toEqual([]);
  });

  it('needs a person to accept a drafted detail', () => {
    const details = { 'dataset/splits': { validationUsed: 'yes' } };
    const provenance = { 'dataset/splits#validationUsed': { source: 'copilot' as const } };
    expect(paths({ details, provenance })).toEqual(['dataset/splits#validationUsed']);
    const accepted = { source: 'copilot' as const, acceptedBy: new Types.ObjectId() };
    expect(paths({ details, provenance: { 'dataset/splits#validationUsed': accepted } })).toEqual(
      [],
    );
    expect(paths({ details, content: emptyContent() })).toEqual(['content']);
  });

  it.each(['manual', 'curator', 'v1_import', 'wizard'] as const)(
    'does not ask about a %s answer',
    (source) => expect(paths({ provenance: { 'dataset/provenance': { source } } })).toEqual([]),
  );
});
