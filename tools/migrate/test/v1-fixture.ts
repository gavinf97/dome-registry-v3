import { BSON, ObjectId, type Document } from 'mongodb';
import { DOME_FIELDS, DOME_SECTIONS } from '../../../registry-ws/src/scoring/fields';

const { Decimal128, Double, Int32, Long } = BSON;

/** Invented people. The ORCIDs are the public test iDs with a correct check digit. */
export const USERS: Document[] = [
  {
    _id: id('u', 1),
    orcid: '0000-0002-1825-0097',
    name: 'Invented Person',
    email: 'invented@example.org',
    roles: 'user',
    organisation: 'undefined',
    organizations: ['nothing'],
  },
  {
    _id: id('u', 2),
    orcid: 'https://orcid.org/0000-0001-5109-3700',
    name: 'Second Invented',
    email: 'second@example.org',
    roles: 'admin',
    organisation: 'GigaScince',
    organizations: ['GigaScience'],
  },
  {
    _id: id('u', 3),
    name: 'No Orcid Invented',
    email: 'third@example.org',
    roles: 'user',
    organizations: ['academia'],
  },
  {
    _id: id('u', 4),
    orcid: '0000-0002-1825-0098',
    name: 'Bad Orcid Invented',
    email: 'fourth@example.org',
    roles: null,
  },
];

/** An id that sorts in order and looks like one made in 2023. */
export function id(kind: 'u' | 'r', n: number): ObjectId {
  return new ObjectId(`64b0${kind === 'u' ? '0a' : '0b'}00${n.toString(16).padStart(16, '0')}`);
}

/** A tidy v1 review, as the v1 service would save it. */
export function review(n: number, over: Document = {}): Document {
  const sections = Object.fromEntries(
    DOME_SECTIONS.map((s) => [
      s,
      {
        ...Object.fromEntries(DOME_FIELDS[s].map((f) => [f, `Invented answer ${n} for ${f}.`])),
        done: new Int32(DOME_FIELDS[s].length),
        skip: new Int32(0),
      },
    ]),
  );
  return {
    _id: id('r', n),
    shortid: `inv${String(n).padStart(7, '0')}`,
    uuid: `a1b2c3d4-e5f6-4890-abcd-${String(n).padStart(12, '0')}`,
    created: new Date(Date.UTC(2023, 0, n)),
    updated: new Date(Date.UTC(2023, 5, n)),
    public: true,
    user: id('u', 1),
    publication: {
      title: `Invented paper ${n}`,
      authors: 'Example A, Example B',
      journal: 'Invented Journal',
      year: '2023',
      doi: `10.1000/invented.${n}`,
      pmid: String(1_000_000 + n),
      pmcid: '',
      tags: ['protein'],
      done: new Int32(0),
      skip: new Int32(0),
    },
    ...sections,
    score: new Int32(21),
    isAiGenerated: false,
    __v: new Int32(0),
    ...over,
  };
}

/** The same with one section changed. */
export function withSection(
  n: number,
  section: string,
  change: Document,
  over: Document = {},
): Document {
  const base = review(n, over);
  return { ...base, [section]: { ...base[section], ...change } };
}

/** Every untidy shape seen or suspected in v1. Invented text throughout. */
export function messyReviews(): Record<string, Document> {
  const list: [string, (n: number) => Document][] = [
    ['tidy', (n) => review(n)],
    ['draft', (n) => review(n, { public: false })],
    [
      'numericPmid',
      (n) => withSection(n, 'publication', { pmid: new Double(12345678), year: new Int32(2021) }),
    ],
    ['longPmid', (n) => withSection(n, 'publication', { pmid: Long.fromNumber(23456789) })],
    [
      'decimalPmid',
      (n) => withSection(n, 'publication', { pmid: Decimal128.fromString('34567890') }),
    ],
    [
      'missingUser',
      (n) => {
        const { user: _u, ...rest } = review(n);
        return rest;
      },
    ],
    ['orphanUser', (n) => review(n, { user: id('u', 99) })],
    ['embeddedUser', (n) => review(n, { user: USERS[1] })],
    ['userWithoutOrcid', (n) => review(n, { user: id('u', 3) })],
    ['userBadOrcid', (n) => review(n, { user: id('u', 4) })],
    ['userUrlOrcid', (n) => review(n, { user: id('u', 2) })],
    [
      'urlDoi',
      (n) => withSection(n, 'publication', { doi: 'https://doi.org/10.1000/INVENTED.URL' }),
    ],
    ['sameDoiPlain', (n) => withSection(n, 'publication', { doi: '10.1000/invented.url ' })],
    ['doiMissing', (n) => withSection(n, 'publication', { doi: 'undefined', pmid: null })],
    [
      'publicationCounts',
      (n) => withSection(n, 'publication', { done: new Int32(5), skip: new Int32(3) }),
    ],
    ['nullCount', (n) => withSection(n, 'dataset', { done: null })],
    ['textCount', (n) => withSection(n, 'dataset', { done: '4' })],
    [
      'noCounts',
      (n) => {
        const base = review(n);
        for (const s of ['publication', ...DOME_SECTIONS]) {
          delete base[s].done;
          delete base[s].skip;
        }
        return base;
      },
    ],
    [
      'reviewState',
      (n) =>
        review(n, {
          reviewState: 'undenfined',
          tags: ['legacy tag', 'protein'],
          update: new Int32(2),
        }),
    ],
    [
      'extraKeys',
      (n) =>
        withSection(
          n,
          'model',
          { invented_extra: 'kept in the raw copy', avаilability: 'odd key' },
          { extraRoot: { a: 1 } },
        ),
    ],
    [
      'nonText',
      (n) =>
        withSection(n, 'evaluation', {
          method: ['one', 'two'],
          measure: new Double(0.5),
          comparison: { a: 1 },
          confidence: true,
          availability: null,
        }),
    ],
    [
      'noAnswers',
      (n) =>
        withSection(
          n,
          'dataset',
          { provenance: 'No', splits: 'not applicable', redundancy: ' N/A ', availability: 'no.' },
          { score: new Int32(17) },
        ),
    ],
    [
      'missingSection',
      (n) => {
        const { model: _m, ...rest } = review(n);
        return rest;
      },
    ],
    ['nullSection', (n) => review(n, { model: null })],
    ['textSection', (n) => review(n, { model: 'not an object' })],
    ['highScore', (n) => review(n, { score: new Int32(23) })],
    [
      'noScore',
      (n) => {
        const { score: _s, ...rest } = review(n);
        return rest;
      },
    ],
    ['publicText', (n) => review(n, { public: 'true' })],
    [
      'dateNumber',
      (n) => review(n, { created: new Double(1_680_000_000_000), updated: '2023-07-01T00:00:00Z' }),
    ],
    [
      'dateMissing',
      (n) => {
        const { created: _c, updated: _u, ...rest } = review(n);
        return rest;
      },
    ],
    ['aiGenerated', (n) => review(n, { isAiGenerated: true })],
    ['aiText', (n) => review(n, { isAiGenerated: 'yes' })],
    [
      'noAiFlag',
      (n) => {
        const { isAiGenerated: _a, ...rest } = review(n);
        return rest;
      },
    ],
    [
      'preprint',
      (n) =>
        withSection(n, 'publication', {
          journal: 'bioRxiv',
          doi: 'doi:10.1101/2023.01.01.123456v2',
          pmcid: 'pmc0012345',
        }),
    ],
    [
      'noShortid',
      (n) => {
        const { shortid: _s, ...rest } = review(n);
        return rest;
      },
    ],
    ['emptyUuid', (n) => review(n, { uuid: '' })],
    ['sameShortidA', (n) => review(n, { shortid: 'duplicate1' })],
    ['sameShortidB', (n) => review(n, { shortid: 'duplicate1' })],
  ];
  return Object.fromEntries(list.map(([name, make], i) => [name, make(i + 1)]));
}

export const BLOCKED = ['noShortid', 'emptyUuid', 'sameShortidA', 'sameShortidB'];
