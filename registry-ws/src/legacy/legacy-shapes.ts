import type { PublicRow } from '../entries/public-entries';
import { escapeRegex, fullContent, fullPublication } from '../entries/text';
import type { Publication } from '../models';
import { DOME_FIELDS, DomeSection } from '../scoring/fields';
import { computeScore, SCORE_MAX } from '../scoring/score';
import type { LegacyQuery } from './legacy-query';

/** The section order of the old documents. */
const SECTIONS: readonly DomeSection[] = ['evaluation', 'optimization', 'model', 'dataset'];
const FILTER_FIELD = {
  title: 'publication/title',
  authors: 'publication/authors',
  publication: 'publication/journal',
  tags: 'publication/tags',
} as const;

/** The old address, used in the old JSON-LD. Citations and search engines know it. */
const REGISTRY = 'https://registry.dome-ml.org';

const isImportedVersion = ({ legacy, revision }: PublicRow): boolean =>
  Boolean(legacy) && revision.versionNumber === 1;

export const legacyId = ({ legacy, _id }: PublicRow): string => legacy?.v1Id ?? String(_id);

/** From 0 to 21. The frozen score while the imported version is the public one. */
export function legacyScore(row: PublicRow): number {
  const frozen = isImportedVersion(row) ? row.legacy?.score : undefined;
  return frozen ?? computeScore(row.revision.content).total;
}

/** A ratio from 0 to 1 with two decimals, which is what the old list returned. */
export function legacyListScore(row: PublicRow): number {
  const frozen = isImportedVersion(row) ? row.legacy?.listScore : undefined;
  return frozen ?? Number((computeScore(row.revision.content).total / SCORE_MAX).toFixed(2));
}

function legacyPublication(stored: Publication): Record<string, unknown> {
  const { title, authors, journal, year, pmid, pmcid, doi, tags } = fullPublication(stored);
  return {
    title,
    authors,
    journal,
    year,
    pmid,
    ...(pmcid ? { pmcid } : {}),
    doi,
    done: 0,
    skip: 0,
    tags,
  };
}

function common(row: PublicRow): Record<string, unknown> {
  const { legacy, revision } = row;
  return {
    _id: legacyId(row),
    shortid: row.shortid,
    uuid: row.uuid,
    created: legacy?.created ?? row.createdAt,
    updated:
      (isImportedVersion(row) ? legacy?.updated : undefined) ??
      revision.publishedAt ??
      revision.updatedAt,
    public: true,
    publication: legacyPublication(revision.publication),
    ...(row.isAiGenerated === null || row.isAiGenerated === undefined
      ? {}
      : { isAiGenerated: row.isAiGenerated }),
  };
}

/** The fields whose text matches, as the old list returned them. */
function matches({ revision }: PublicRow, query: LegacyQuery): Record<string, unknown> {
  const pattern = new RegExp(escapeRegex(query.text), 'i');
  const publication = fullPublication(revision.publication);
  const content = fullContent(revision.content);
  const values: [string, string | string[]][] = SECTIONS.flatMap((s) =>
    DOME_FIELDS[s].map((f): [string, string] => [`${s}/${f}`, content[s][f] ?? '']),
  );
  for (const [field, value] of Object.entries(publication))
    values.push([`publication/${field}`, value as string | string[]]);
  const only = query.filter === 'all' ? null : FILTER_FIELD[query.filter];
  return Object.fromEntries(
    values.filter(
      ([path, value]) =>
        (!only || path === only) &&
        (Array.isArray(value) ? value.some((v) => pattern.test(v)) : pattern.test(value)),
    ),
  );
}

export function legacyListRow(row: PublicRow, query: LegacyQuery): Record<string, unknown> {
  return {
    ...common(row),
    score: legacyListScore(row),
    ...(query.text === '' ? {} : { matches: matches(row, query) }),
  };
}

/** One entry in the old form. The old form also held the owner's account id, which is left out. */
export function legacyDetail(row: PublicRow): Record<string, unknown> {
  const content = fullContent(row.revision.content);
  const { sections } = computeScore(content);
  const part = (s: DomeSection): Record<string, unknown> => ({ ...content[s], ...sections[s] });
  return {
    ...common(row),
    dataset: part('dataset'),
    optimization: part('optimization'),
    model: part('model'),
    evaluation: part('evaluation'),
    score: legacyScore(row),
  };
}

export function legacyLatestRow(row: PublicRow): Record<string, unknown> {
  const { title, authors, journal, year } = fullPublication(row.revision.publication);
  return {
    _id: legacyId(row),
    title,
    authors,
    shortid: row.shortid,
    journal,
    year,
    created: row.legacy?.created ?? row.createdAt,
    score: legacyScore(row),
  };
}

/** The old JSON-LD. The old one linked every paper to another article, which is corrected here. */
export function legacyMarkup(row: PublicRow): Record<string, unknown> {
  const { title, doi, pmid } = fullPublication(row.revision.publication);
  return {
    '@context': 'https://schema.org',
    '@type': 'Study',
    '@id': `${REGISTRY}/review/${row.shortid}`,
    'http://purl.org/dc/terms/conformsTo': {
      '@id': 'https://bioschemas.org/profiles/Study/0.3-DRAFT',
      '@type': 'CreativeWork',
    },
    includedInDataset: `${REGISTRY}/#Dataset`,
    citation: {
      '@type': 'ScholarlyArticle',
      '@id': doi,
      name: title,
      url: doi,
      sameAs: [
        ...(doi.startsWith('10.') ? [`https://doi.org/${encodeURI(doi)}`] : []),
        ...(pmid ? [`https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`] : []),
      ],
    },
  };
}
