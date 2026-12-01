import type { EntryDetailDto, FlagDto, PublicationDto, TombstoneDto } from './dto/views';

const LICENCE = 'https://creativecommons.org/licenses/by/4.0/';
const DOME = { '@type': 'Organization', name: 'DOME', url: 'https://dome-ml.org/' };

const present = (value: string): string | undefined => value.trim() || undefined;

const FLAGGED: Record<FlagDto['kind'], string> = {
  retracted: 'The paper was retracted.',
  concern: 'A concern was raised about this entry.',
  other: 'There is a notice on this entry.',
};

const notice = (text: string, at: Date): Record<string, unknown> => ({
  '@type': 'Comment',
  text,
  dateCreated: at.toISOString(),
});

function paper(p: PublicationDto, flag?: FlagDto): Record<string, unknown> | undefined {
  const sameAs = [
    p.pmid && `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(p.pmid)}/`,
    p.pmcid && `https://www.ncbi.nlm.nih.gov/pmc/articles/${encodeURIComponent(p.pmcid)}/`,
  ].filter(Boolean);
  if (!p.title) return undefined;
  return {
    '@type': 'ScholarlyArticle',
    '@id': p.doi ? `https://doi.org/${encodeURI(p.doi)}` : undefined,
    name: p.title,
    identifier: present(p.doi),
    author: present(p.authors),
    datePublished: present(p.year),
    isPartOf: p.journal ? { '@type': 'Periodical', name: p.journal } : undefined,
    sameAs: sameAs.length ? sameAs : undefined,
    creativeWorkStatus: flag?.kind === 'retracted' ? 'Retracted' : undefined,
  };
}

/**
 * schema.org JSON-LD that follows the Bioschemas Dataset profile 1.0. It names a person only by the
 * public name and ORCID they agreed to show, and never holds an email address.
 */
export function toJsonLd(entry: EntryDetailDto, origin: string): Record<string, unknown> {
  const url = `${origin}/review/${entry.id}`;
  const { flag } = entry;
  const owner = entry.owner?.orcid
    ? {
        '@type': 'Person',
        '@id': `https://orcid.org/${entry.owner.orcid}`,
        name: entry.owner.name,
      }
    : DOME;
  const document = {
    '@context': ['https://schema.org/', { dct: 'http://purl.org/dc/terms/' }],
    '@type': 'Dataset',
    '@id': url,
    'dct:conformsTo': {
      '@type': 'CreativeWork',
      '@id': 'https://bioschemas.org/profiles/Dataset/1.0-RELEASE',
    },
    name: `DOME report: ${entry.title}`.slice(0, 500),
    description:
      `A report on the machine learning methods of a published paper, written against DOME schema ` +
      `${entry.schemaVersion}. It answers ${entry.score.total} of ${entry.score.max} questions on ` +
      `data, optimisation, model and evaluation. Paper: ${entry.title}`.slice(0, 4000),
    url,
    identifier: [`https://identifiers.org/dome:${entry.id}`, url],
    keywords: [
      'machine learning',
      'DOME recommendations',
      'reporting standards',
      ...entry.publication.tags,
    ],
    license: LICENCE,
    version: String(entry.version),
    datePublished: entry.publishedAt?.toISOString(),
    dateModified: entry.updatedAt.toISOString(),
    creativeWorkStatus: 'Published',
    comment: flag && notice(`${FLAGGED[flag.kind]} ${flag.reason}`, flag.at),
    creator: owner,
    publisher: DOME,
    includedInDataCatalog: {
      '@type': 'DataCatalog',
      '@id': `${origin}/#DataCatalog`,
      name: 'DOME Registry',
      url: `${origin}/`,
    },
    citation: paper(entry.publication, flag),
    distribution: {
      '@type': 'DataDownload',
      contentUrl: `${origin}/api/entries/${entry.id}/schema.json`,
      encodingFormat: 'application/json',
    },
    variableMeasured: {
      '@type': 'PropertyValue',
      name: 'DOME score',
      value: entry.score.total,
      minValue: 0,
      maxValue: entry.score.max,
    },
  };
  return tidy(document);
}

/** For a removed entry: the paper and the notice, and none of the answers. */
export function removedJsonLd(tombstone: TombstoneDto, origin: string): Record<string, unknown> {
  const { id, publication, removed } = tombstone;
  const url = `${origin}/review/${id}`;
  return tidy({
    '@context': 'https://schema.org/',
    '@type': 'CreativeWork',
    '@id': url,
    name: `DOME report: ${publication?.title ?? id}`.slice(0, 500),
    url,
    identifier: [`https://identifiers.org/dome:${id}`, url],
    creativeWorkStatus: 'Removed',
    comment: notice(`This entry was removed. ${removed.reason}`, removed.at),
    publisher: DOME,
    citation: publication && paper(publication),
  });
}

/** Leaves out what is not set. */
const tidy = (document: object): Record<string, unknown> =>
  JSON.parse(JSON.stringify(document)) as Record<string, unknown>;
