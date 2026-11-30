import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { BSON, ObjectId, type Document } from 'mongodb';
import { computeScore } from '../../../registry-ws/src/scoring/score';
import { chainIntact, seal } from '../audit';
import { mapReview, toText, IMPORT_NOTE, type Mapped } from '../map-review';
import { normaliseDoi, normaliseOrcid, normalisePmcid, normalisePmid } from '../normalise';
import { schemaChecker, toSchemaDocument } from '../schema-document';
import { BLOCKED, messyReviews, USERS } from './v1-fixture';

/** Set REGISTRY_WS_DIR to compare with another checkout of the API. */
const ws = process.env.REGISTRY_WS_DIR ?? join(__dirname, '../../../registry-ws');
const context = {
  owners: new Map(USERS.map((u) => [String(u._id), { orcid: u.orcid }])),
  journals: new Map([['inv0000001', '101234567']]),
};
const all = messyReviews();
const map = (name: string): Mapped => {
  const result = mapReview(BSON.serialize(all[name]!), context);
  assert.equal(result.state, 'ready', name);
  return (result as { mapped: Mapped }).mapped;
};
const codes = (m: Mapped) => m.notes.map((n) => [n.code, n.path, n.type].filter(Boolean).join(' '));

describe('mapping', () => {
  it('publishes a public review as version 1 and keeps the ids', () => {
    const m = map('tidy');
    assert.equal(m.entry.shortid, 'inv0000001');
    assert.equal(m.entry.uuid, all.tidy!.uuid);
    assert.equal(String(m.entry._id), String(all.tidy!._id));
    assert.deepEqual(m.entry.publishedRevisionId, m.revision._id);
    assert.equal(m.entry.workingRevisionId, null);
    assert.equal(m.revision.versionNumber, 1);
    assert.equal(m.revision.state, 'published');
    assert.equal(m.revision.changeNote, IMPORT_NOTE);
    assert.equal(m.entry.ownerId, null);
    assert.equal(m.entry.legacy.ownerOrcid, '0000-0002-1825-0097');
    assert.equal(m.entry.journalId, '101234567');
    assert.equal(m.entry.journalSource, 'import');
    assert.equal(m.event.action, 'imported');
    assert.deepEqual(codes(m), []);
  });

  it('keeps a private review as a working draft', () => {
    const m = map('draft');
    assert.equal(m.entry.publishedRevisionId, null);
    assert.deepEqual(m.entry.workingRevisionId, m.revision._id);
    assert.equal(m.entry.publishedVersions, 0);
    assert.equal(m.revision.state, 'draft');
    assert.ok(!('versionNumber' in m.revision) && !('publishedAt' in m.revision));
    assert.equal(m.event.isPublic, false);
    assert.equal(m.entry.journalId, null);
    assert.equal(m.entry.journalSource, 'none');
    assert.equal(m.entry.legacy.journalText, 'Invented Journal');
  });

  it('publishes only on a stored true', () => {
    assert.equal(map('publicText').isPublic, false);
    assert.ok(codes(map('publicText')).includes('public_not_boolean public string'));
  });

  for (const [name, pmid] of [
    ['numericPmid', '12345678'],
    ['longPmid', '23456789'],
    ['decimalPmid', '34567890'],
  ] as const)
    it(`turns ${name} into text`, () => {
      const m = map(name);
      assert.equal(m.revision.publication.pmid, pmid);
      assert.equal(m.entry.normalised.pmid, pmid);
      assert.ok(codes(m).some((c) => c.startsWith('converted_to_text publication/pmid')));
    });

  it('normalises identifiers and keeps the text', () => {
    const m = map('urlDoi');
    assert.equal(m.entry.normalised.doi, '10.1000/invented.url');
    assert.equal(m.revision.publication.doi, 'https://doi.org/10.1000/INVENTED.URL');
    assert.equal(map('sameDoiPlain').entry.normalised.doi, '10.1000/invented.url');
    assert.deepEqual(map('doiMissing').entry.normalised, {});
    assert.ok(codes(map('doiMissing')).includes('no_identifier'));
    assert.equal(map('preprint').entry.normalised.pmcid, 'PMC12345');
  });

  it('reports owners without naming them', () => {
    for (const [name, code] of [
      ['missingUser', 'owner_missing'],
      ['orphanUser', 'owner_not_found'],
      ['userWithoutOrcid', 'owner_without_orcid'],
      ['userBadOrcid', 'owner_orcid_invalid'],
      ['embeddedUser', 'owner_embedded'],
    ] as const)
      assert.ok(
        map(name).notes.some((n) => n.code === code),
        name,
      );
    assert.equal(map('embeddedUser').entry.legacy.ownerOrcid, '0000-0001-5109-3700');
    assert.equal(map('userUrlOrcid').entry.legacy.ownerOrcid, '0000-0001-5109-3700');
    for (const name of ['missingUser', 'orphanUser', 'userWithoutOrcid', 'userBadOrcid'])
      assert.ok(!('ownerOrcid' in map(name).entry.legacy), name);
  });

  it('carries no name or address from the users', () => {
    for (const name of Object.keys(all).filter((n) => !BLOCKED.includes(n)))
      assert.doesNotMatch(
        BSON.EJSON.stringify(map(name)),
        /example\.org|Invented Person|Second Invented|GigaScince/,
        name,
      );
  });

  it('turns answers that are not text into text and reports them', () => {
    const m = map('nonText');
    assert.deepEqual(m.revision.content.evaluation, {
      method: 'one, two',
      measure: '0.5',
      comparison: '{"a":1}',
      confidence: 'true',
      availability: '',
    });
    assert.equal(codes(m).filter((c) => c.startsWith('converted_to_text evaluation/')).length, 5);
  });

  it('reports extra keys and hides unusual ones', () => {
    const c = codes(map('extraKeys'));
    assert.ok(c.includes('extra_key model/invented_extra string'));
    assert.ok(c.includes('extra_key model/(unusual key) string'));
    assert.ok(c.includes('extra_key extraRoot object'));
    assert.ok(!('invented_extra' in map('extraKeys').revision.content.model));
  });

  it('reports the review state and joins the tags', () => {
    const m = map('reviewState');
    assert.ok(codes(m).includes('review_state_not_carried undenfined'));
    assert.deepEqual(m.revision.publication.tags, ['protein', 'legacy tag']);
  });

  it('handles dates', () => {
    const m = map('dateNumber');
    assert.equal(m.entry.createdAt.getTime(), 1_680_000_000_000);
    assert.equal(m.entry.updatedAt.toISOString(), '2023-07-01T00:00:00.000Z');
    const missing = map('dateMissing');
    assert.deepEqual(missing.entry.createdAt, (missing.entry._id as ObjectId).getTimestamp());
  });

  it('keeps the AI flag only when it is true or false', () => {
    assert.equal(map('tidy').entry.isAiGenerated, false);
    assert.equal(map('aiGenerated').entry.isAiGenerated, true);
    assert.equal(map('aiText').entry.isAiGenerated, null);
    assert.equal(map('noAiFlag').entry.isAiGenerated, null);
  });

  it('freezes both old scores and computes the new one', () => {
    for (const [name, old, list, now] of [
      ['tidy', 21, 1, 21],
      ['noAnswers', 17, 1, 19],
      ['publicationCounts', 21, 0.9, 21],
      ['highScore', 23, 1, 21],
      ['noScore', null, 1, 21],
      ['nullCount', 21, null, 21],
      ['textCount', 21, null, 21],
      ['noCounts', 21, null, 21],
      ['missingSection', 21, 1, 17],
      ['nullSection', 21, null, 17],
      ['textSection', 21, null, 17],
    ] as const) {
      const m = map(name);
      assert.deepEqual(
        [m.entry.legacy.score, m.entry.legacy.listScore, m.revision.score.total],
        [old, list, now],
        name,
      );
      assert.equal(m.revision.score.total, computeScore(m.revision.content).total);
    }
    assert.ok(codes(map('textCount')).includes('old_list_score_failed'));
    assert.ok(codes(map('noCounts')).includes('old_list_score_failed'));
  });

  it('blocks a review with no short id or uuid', () => {
    for (const name of ['noShortid', 'emptyUuid'])
      assert.equal(mapReview(BSON.serialize(all[name]!), context).state, 'blocked');
  });

  it('gives the same documents every time', () => {
    assert.deepEqual(map('nonText'), map('nonText'));
  });

  it('follows schema v1.0.0', () => {
    const check = schemaChecker();
    for (const name of Object.keys(all).filter((n) => !BLOCKED.includes(n))) {
      const m = map(name);
      assert.deepEqual(check(toSchemaDocument(m.entry, m.revision)), [], name);
    }
    assert.notDeepEqual(
      check({ ...toSchemaDocument(map('tidy').entry, map('tidy').revision), score: 22 }),
      [],
    );
  });

  const projection = join(ws, 'src/schema-document/to-schema-document.ts');
  it(
    'matches the projection in registry-ws',
    { skip: !existsSync(projection) && 'not merged yet' },
    () => {
      const theirs = require(projection).toSchemaDocument as (e: Document, r: Document) => Document;
      for (const name of Object.keys(all).filter((n) => !BLOCKED.includes(n))) {
        const m = map(name);
        assert.deepEqual(toSchemaDocument(m.entry, m.revision), theirs(m.entry, m.revision), name);
      }
    },
  );
});

describe('models in registry-ws', () => {
  const mongoose = join(ws, 'node_modules/mongoose');
  it(
    'accept every document',
    { skip: !existsSync(mongoose) && 'registry-ws is not installed' },
    () => {
      const { model } = require(mongoose) as {
        model: (
          name: string,
          schema: unknown,
        ) => new (doc: Document) => { validateSync(): unknown };
      };
      const models = require(join(ws, 'src/models/index.ts'));
      const Entry = model('EntryCheck', models.entrySchema);
      const Revision = model('RevisionCheck', models.revisionSchema);
      const Audit = model('AuditCheck', models.auditSchema);
      for (const name of Object.keys(all).filter((n) => !BLOCKED.includes(n))) {
        const m = map(name);
        const event = { ...m.event, at: new Date(), hash: 'x' };
        // strict: 'throw' refuses any key the model does not know.
        assert.equal(new Entry(plainIds(m.entry)).validateSync(), undefined, name);
        assert.equal(new Revision(plainIds(m.revision)).validateSync(), undefined, name);
        assert.equal(new Audit(plainIds(event)).validateSync(), undefined, name);
      }
    },
  );
});

/** The two packages have their own ObjectId class, so ids cross as text. */
function plainIds(doc: Document): Document {
  return Object.fromEntries(
    Object.entries(doc).map(([k, v]) => [k, v instanceof ObjectId ? v.toHexString() : v]),
  );
}

describe('text', () => {
  it('keeps strings exactly', () => assert.deepEqual(toText('  a b '), { text: '  a b ' }));
  for (const [value, text] of [
    [1e21, '1000000000000000000000'],
    [NaN, ''],
    [-0, '0'],
    [0.1, '0.1'],
    [null, ''],
    [undefined, ''],
    [[1, [2, null]], '1, 2'],
    [new Date(NaN), ''],
  ] as const)
    it(`turns ${String(value)} into "${text}"`, () => assert.equal(toText(value).text, text));
});

describe('identifiers', () => {
  for (const [from, to] of [
    ['10.1000/ABC', '10.1000/abc'],
    [' doi: 10.1000/abc. ', '10.1000/abc'],
    ['https://dx.doi.org/10.1000%2Fabc', '10.1000/abc'],
    ['https://doi.org/10.1000/abc?x=1#y', '10.1000/abc'],
    ['10.1016/S0140-6736(20)30183-5', '10.1016/s0140-6736(20)30183-5'],
    ['(see 10.1000/a(b))', '10.1000/a(b)'],
    ['https://example.org/articles/10.1000/abc/full', '10.1000/abc'],
    ['undefined', undefined],
    ['', undefined],
    ['https://example.org/paper', undefined],
    ['110.1000/abc', undefined],
    ['%', undefined],
  ] as const)
    it(`DOI ${from}`, () => assert.equal(normaliseDoi(from), to));
  for (const [from, to] of [
    ['12345', '12345'],
    ['PMID: 0012345', '12345'],
    ['https://pubmed.ncbi.nlm.nih.gov/12345/', '12345'],
    ['PMC12345', undefined],
    ['0', undefined],
    ['12 34', undefined],
    ['', undefined],
  ] as const)
    it(`PMID ${from}`, () => assert.equal(normalisePmid(from), to));
  for (const [from, to] of [
    ['PMC123', 'PMC123'],
    ['pmc00123', 'PMC123'],
    ['123', 'PMC123'],
    ['PMC123.2', 'PMC123'],
    ['https://www.ncbi.nlm.nih.gov/pmc/articles/PMC123/', 'PMC123'],
    ['none', undefined],
    ['', undefined],
  ] as const)
    it(`PMCID ${from}`, () => assert.equal(normalisePmcid(from), to));
  for (const [from, to] of [
    ['0000-0002-1825-0097', '0000-0002-1825-0097'],
    ['https://orcid.org/0000000218250097', '0000-0002-1825-0097'],
    ['0000-0002-1694-233x', '0000-0002-1694-233X'],
    ['0000-0002-1825-0098', undefined],
    ['', undefined],
    [5, undefined],
  ] as const)
    it(`ORCID ${from}`, () => assert.equal(normaliseOrcid(from), to));
});

describe('audit seal', () => {
  const key = 'k'.repeat(64);
  const event = {
    stream: '64b00b000000000000000001',
    seq: 1,
    at: new Date(1_700_000_000_000),
    actorId: null,
    actorRole: 'system',
    action: 'imported',
    revisionId: new ObjectId('64b00b000000000000000002'),
    changedFields: [],
    reason: IMPORT_NOTE,
    scoreAfter: 21,
    detail: { source: 'registry-v1', sourceHash: 'ab'.repeat(32) },
    isPublic: true,
    previousHash: '',
  };
  /** Made with registry-ws/src/audit/chain.ts. */
  const VECTOR =
    '9bcf6463a6fdd0e648a0a92a0354d926450e50dab829f98791e15328f645fa08.ee8bb2591aecadc8db2633562a53b75822e7a62da3ba1ed15175adaca554ca95';

  it('matches the shared vector', () => assert.equal(seal(key, event), VECTOR));

  it('finds a change, another key and a missing first event', () => {
    const sealed = { ...event, hash: seal(key, event) };
    assert.ok(chainIntact(key, [sealed]));
    assert.ok(chainIntact(undefined, [sealed]));
    assert.ok(!chainIntact(key, [{ ...sealed, scoreAfter: 20 }]));
    assert.ok(!chainIntact('x'.repeat(64), [sealed]));
    assert.ok(!chainIntact(key, [{ ...sealed, seq: 2 }]));
  });

  const chain = join(ws, 'src/audit/chain.ts');
  it('is accepted by registry-ws', { skip: !existsSync(chain) && 'not merged yet' }, () => {
    const theirs = require(chain) as {
      sealEvent(key: string, event: object): string;
      isChainIntact(key: string, events: object[]): boolean;
    };
    assert.equal(theirs.sealEvent(key, event), seal(key, event));
    assert.ok(theirs.isChainIntact(key, [{ ...event, hash: seal(key, event) }]));
  });
});
