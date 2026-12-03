import { Injectable } from '@nestjs/common';
import { HttpClient, UpstreamUnavailable } from './http-client';
import {
  Identifier,
  normaliseDoi,
  normaliseOrcids,
  normalisePmcid,
  normalisePmid,
} from './identifiers';
import { array, Json, line, object, parseObject, title } from './json';
import { MAX, Paper } from './paper';

const TIMEOUT_MS = 12_000;
const SEARCH_BYTES = 4_000_000;
const XML_BYTES = 12_000_000;
const FULL_TEXT_TIMEOUT_MS = 20_000;
const MAX_AUTHORS = 500;

/** Published record first, then the PMC copy, then the preprint. */
const SOURCES = ['MED', 'PMC', 'PPR'];

@Injectable()
export class EuropePmc {
  constructor(private readonly http: HttpClient) {}

  async find(id: Identifier): Promise<Paper | null> {
    const body = await this.http.get('europePmc', {
      segments: ['search'],
      query: { query: queryFor(id), resultType: 'core', format: 'json', pageSize: '5' },
      accept: 'application/json',
      maxBytes: SEARCH_BYTES,
      timeoutMs: TIMEOUT_MS,
    });
    const answer = parseObject(body);
    const list = object(answer?.resultList);
    if (!answer || typeof answer.hitCount !== 'number' || !list) throw new UpstreamUnavailable();
    return choosePaper(array(list.result, 5), id);
  }

  /** The XML of an open paper, or null when there is none. */
  fullTextXml(pmcid: string): Promise<string | null> {
    return this.http.get('europePmc', {
      segments: [pmcid, 'fullTextXML'],
      accept: 'application/xml',
      maxBytes: XML_BYTES,
      timeoutMs: FULL_TEXT_TIMEOUT_MS,
    });
  }
}

/** Every value has been through `parseIdentifier`, so it holds no quote or backslash. */
export function queryFor(id: Identifier): string {
  if (/["\\]/.test(id.value)) throw new UpstreamUnavailable();
  switch (id.kind) {
    case 'doi':
      return `DOI:"${id.value}"`;
    case 'pmid':
      return `EXT_ID:"${id.value}" AND SRC:MED`;
    case 'pmcid':
      return `PMCID:"${id.value}"`;
    case 'ppr':
      return `EXT_ID:"${id.value}" AND SRC:PPR`;
  }
}

/** The search can return near matches, so the record must carry the identifier that was asked for. */
export function choosePaper(results: unknown[], id: Identifier): Paper | null {
  const matching = results
    .map(object)
    .filter((r): r is Json => r !== null && SOURCES.includes(String(r.source)))
    .filter((r) => carries(r, id))
    .sort((a, b) => SOURCES.indexOf(String(a.source)) - SOURCES.indexOf(String(b.source)));
  return matching[0] ? toPaper(matching[0]) : null;
}

function carries(r: Json, id: Identifier): boolean {
  switch (id.kind) {
    case 'doi':
      return normaliseDoi(r.doi) === id.value;
    case 'pmid':
      return r.source === 'MED' && (normalisePmid(r.pmid) ?? normalisePmid(r.id)) === id.value;
    case 'pmcid':
      return normalisePmcid(r.pmcid) === id.value;
    case 'ppr':
      return r.source === 'PPR' && r.id === id.value;
  }
}

export function toPaper(r: Json): Paper | null {
  const name = title(r.title, MAX.title);
  if (!name) return null;
  const preprint = r.source === 'PPR';
  const info = object(r.journalInfo);
  const journal = object(info?.journal);
  const server = object(r.bookOrReportDetails);
  const doi = normaliseDoi(r.doi);
  const pmid = normalisePmid(r.pmid);
  const pmcid = normalisePmcid(r.pmcid);
  const venues = preprint
    ? [line(server?.publisher, MAX.journal)]
    : [
        line(journal?.title, MAX.journal),
        line(journal?.isoabbreviation, MAX.journal),
        line(journal?.medlineAbbreviation, MAX.journal),
      ];
  const nlmId = line(journal?.nlmid, 20);
  const licence = line(r.license, MAX.licence).toLowerCase();
  const openAccess = r.isOpenAccess === 'Y';
  const authorOrcids = orcidsOf(r);
  return {
    publication: {
      title: name,
      authors: line(r.authorString, MAX.authors).replace(/\.$/, ''),
      journal: venues[0] ?? '',
      year: year(r.pubYear) || year(info?.yearOfPublication),
      doi: doi ?? '',
      pmid: pmid ?? '',
      pmcid: pmcid ?? '',
      tags: [],
      ...(authorOrcids.length ? { authorOrcids } : {}),
    },
    ids: { ...(doi && { doi }), ...(pmid && { pmid }), ...(pmcid && { pmcid }) },
    preprint,
    ...(!preprint && nlmId ? { nlmId } : {}),
    issns: preprint ? [] : [line(journal?.issn, 20), line(journal?.essn, 20)].filter(Boolean),
    venues: venues.filter(Boolean),
    openAccess,
    ...(licence ? { licence } : {}),
    fullText: openAccess && r.inEPMC === 'Y' && pmcid !== undefined,
  };
}

/** The ORCID iDs in `authorList`, where the record gives them. */
function orcidsOf(r: Json): string[] {
  const authors = array(object(r.authorList)?.author, MAX_AUTHORS);
  return normaliseOrcids(
    authors.map((a) => {
      const id = object(object(a)?.authorId);
      return id?.type === 'ORCID' ? id.value : undefined;
    }),
  );
}

function year(value: unknown): string {
  const text = typeof value === 'number' ? String(value) : value;
  return typeof text === 'string' && /^(?:1[5-9]|20)\d{2}$/.test(text) ? text : '';
}
