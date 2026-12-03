/**
 * The one place where paper identifiers are read and put into a single form. Everything here is a
 * pure function. A web address a person gives is only read for an identifier and is never opened.
 */
import { isOrcid } from '../accounts/orcid';

export type Identifier =
  | { kind: 'doi'; value: string }
  | { kind: 'pmid'; value: string }
  | { kind: 'pmcid'; value: string }
  /** A Europe PMC preprint id such as PPR188088. */
  | { kind: 'ppr'; value: string };

const MAX_INPUT = 2000;
const MAX_ORCIDS = 200;
const MAX_DOI = 300;
/** No white space, quotes, backslash, or the characters that end a DOI in running text. */
const DOI = /10\.\d{4,9}(?:\.\d+)*\/[^\s"'`\\{}|^]+/;
const PAGE_SUFFIX =
  /(?:\.full(?:[.-]text)?(?:\.pdf)?|\.abstract|\.pdf|\/(?:full(?:\/(?:pdf|html))?|abstract|e?pdf|html|meta|fulltext))$/i;

const PMC_HOSTS = new Set(['pmc.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov', 'ncbi.nlm.nih.gov']);
const PUBMED_HOSTS = new Set([
  'pubmed.ncbi.nlm.nih.gov',
  'www.ncbi.nlm.nih.gov',
  'ncbi.nlm.nih.gov',
  'm.pubmed.ncbi.nlm.nih.gov',
]);
const EPMC_HOSTS = new Set(['europepmc.org', 'www.europepmc.org']);
const ARXIV_HOSTS = new Set(['arxiv.org', 'www.arxiv.org', 'export.arxiv.org']);
const DOI_HOSTS = new Set(['doi.org', 'dx.doi.org', 'www.doi.org']);
const BIORXIV_HOSTS = /^(?:www\.|connect\.)?(?:biorxiv|medrxiv)\.org$/;

/** Reads one identifier, or returns null when the text holds none. */
export function parseIdentifier(text: unknown): Identifier | null {
  if (typeof text !== 'string' || text.length > MAX_INPUT) return null;
  const input = tidy(text);
  if (!input) return null;
  const url = asUrl(input);
  if (url) return fromUrl(url);
  return fromText(input);
}

export function normaliseDoi(text: unknown): string | undefined {
  const id = parseIdentifier(text);
  return id?.kind === 'doi' ? id.value : undefined;
}

export function normalisePmid(text: unknown): string | undefined {
  const id = parseIdentifier(text);
  return id?.kind === 'pmid' ? id.value : undefined;
}

/** Reads "PMC123". In a field that can only hold a PMCID, bare digits are read as one too. */
export function normalisePmcid(text: unknown): string | undefined {
  if (typeof text === 'string') {
    const bare = /^\s*(?:pmcid\s*:?\s*)?0*([1-9]\d{0,9})(?:\.\d+)?\s*$/i.exec(text);
    if (bare) return `PMC${bare[1]}`;
  }
  const id = parseIdentifier(text);
  return id?.kind === 'pmcid' ? id.value : undefined;
}

/** An ORCID iD in the bare form, from a bare iD or an orcid.org address. */
export function normaliseOrcid(text: unknown): string | undefined {
  if (typeof text !== 'string' || text.length > 100) return undefined;
  const match = /^\s*(?:https?:\/\/(?:www\.)?orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dXx])\/?\s*$/.exec(
    text,
  );
  const id = match?.[1]?.toUpperCase();
  return isOrcid(id) ? id : undefined;
}

/** Each iD once, in the order given, up to `max`. */
export function normaliseOrcids(values: unknown[], max = MAX_ORCIDS): string[] {
  const ids = values.map(normaliseOrcid).filter((id): id is string => id !== undefined);
  return [...new Set(ids)].slice(0, max);
}

export interface NormalisedIds {
  doi?: string;
  pmid?: string;
  pmcid?: string;
}

/** Each field on its own. A DOI typed into the PMID field is not moved. */
export function normaliseIds(publication: {
  doi?: unknown;
  pmid?: unknown;
  pmcid?: unknown;
}): NormalisedIds {
  const doi = normaliseDoi(publication.doi);
  const pmid = normalisePmid(publication.pmid);
  const pmcid = normalisePmcid(publication.pmcid);
  return { ...(doi && { doi }), ...(pmid && { pmid }), ...(pmcid && { pmcid }) };
}

/** Removes invisible characters and surrounding punctuation, and reads odd dashes as hyphens. */
function tidy(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .trim()
    .replace(/^[<([{"'\s]+/, '')
    .replace(/["'\s]+$/, '');
}

/** Undoes percent-encoding, also when it was applied more than once. */
function decode(text: string): string {
  let out = text;
  for (let i = 0; i < 3 && /%[0-9a-f]{2}/i.test(out); i++) {
    try {
      out = decodeURIComponent(out);
    } catch {
      break;
    }
  }
  return out;
}

function asUrl(input: string): URL | null {
  const full = /^https?:\/\//i.test(input)
    ? input
    : /^(?:www\.|dx\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:org|gov|com|net|uk|eu|io|edu)\//i.test(input)
      ? `https://${input}`
      : null;
  if (!full) return null;
  try {
    return new URL(trimEnd(full));
  } catch {
    return null;
  }
}

function fromText(input: string): Identifier | null {
  const doi = /^(?:doi\s*[:=]?\s*)?(?=10(?:\.|%2e))/i.exec(input);
  if (doi) return asDoi(decode(input.slice(doi[0].length)));
  const pmc = /^(?:pmcid\s*:?\s*)?PMC\s?0*([1-9]\d{0,9})(?:\.\d+)?[.,;)\]}>]*$/i.exec(input);
  if (pmc) return { kind: 'pmcid', value: `PMC${pmc[1]}` };
  const pmid = /^(?:(?:pubmed|pmid)\s*(?:id)?\s*:?\s*)?0*([1-9]\d{0,8})[.,;)\]}>]*$/i.exec(input);
  if (pmid) return { kind: 'pmid', value: pmid[1]! };
  const ppr = /^PPR0*([1-9]\d{0,9})$/i.exec(input);
  if (ppr) return { kind: 'ppr', value: `PPR${ppr[1]}` };
  if (/^arxiv\s*:/i.test(input)) return asArxiv(input.replace(/^arxiv\s*:\s*/i, ''));
  if (/^\d{4}\.\d{4,5}(?:v\d+)?$/.test(input)) return asArxiv(input);
  return null;
}

function fromUrl(url: URL): Identifier | null {
  const host = url.hostname.toLowerCase();
  const path = decode(url.pathname);

  if (DOI_HOSTS.has(host)) return asDoi(path.replace(/^\/+(?:doi:)?/i, ''));
  if (ARXIV_HOSTS.has(host)) {
    const id = /^\/(?:abs|pdf|html|format|e-print)\/(.+?)(?:\.pdf)?\/?$/i.exec(path);
    return id ? asArxiv(id[1]!) : null;
  }
  if (PMC_HOSTS.has(host)) {
    const id = /^\/(?:pmc\/)?articles\/PMC0*([1-9]\d{0,9})(?:\.\d+)?(?:\/|$)/i.exec(path);
    if (id) return { kind: 'pmcid', value: `PMC${id[1]}` };
  }
  if (PUBMED_HOSTS.has(host)) {
    const id = /^\/(?:pubmed\/)?0*([1-9]\d{0,8})\/?$/i.exec(path);
    return id ? { kind: 'pmid', value: id[1]! } : null;
  }
  if (EPMC_HOSTS.has(host)) return fromEuropePmc(path);
  if (BIORXIV_HOSTS.test(host)) {
    const content = /^\/content\/(?:biorxiv\/early\/[\d/]+\/|medrxiv\/early\/[\d/]+\/)?(.+)$/i.exec(
      path,
    );
    if (!content) return null;
    if (content[1]!.startsWith('10.')) return asDoi(content[1]!);
    // The early address holds the number without its prefix.
    const early = /^(\d{4}\.\d{2}\.\d{2}\.\d{6,8})/.exec(content[1]!);
    return early ? asDoi(`10.1101/${early[1]}`) : null;
  }
  return fromAnyUrl(url, path);
}

function fromEuropePmc(path: string): Identifier | null {
  const match =
    /^\/(?:article|abstract|articles)\/(?:(MED|PMC|PPR)\/)?((?:PMC|PPR)?)0*([1-9]\d{0,9})(?:\.\d+)?\/?$/i.exec(
      path,
    );
  if (!match) return null;
  const source = (match[2] || match[1] || '').toUpperCase();
  if (source === 'PMC') return { kind: 'pmcid', value: `PMC${match[3]}` };
  if (source === 'PPR') return { kind: 'ppr', value: `PPR${match[3]}` };
  if (source === 'MED' && match[3]!.length <= 9) return { kind: 'pmid', value: match[3]! };
  return null;
}

/** A publisher page with the DOI in its path or in a query value. */
function fromAnyUrl(url: URL, path: string): Identifier | null {
  const inPath = DOI.exec(path);
  if (inPath) {
    // Oxford puts its own article number after the DOI.
    const isOxford = url.hostname.toLowerCase() === 'academic.oup.com';
    return asDoi(isOxford ? inPath[0].replace(/(\/[^/]+)\/\d+\/?$/, '$1') : inPath[0]);
  }
  for (const value of url.searchParams.values()) {
    const found = DOI.exec(value);
    if (found) return asDoi(found[0]);
  }
  return null;
}

function asArxiv(text: string): Identifier | null {
  const match = /^(?:arxiv\s*:\s*)?(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?$/i.exec(
    text.replace(/[.,;)\]}>]+$/, ''),
  );
  return match ? { kind: 'doi', value: `10.48550/arxiv.${match[1]!.toLowerCase()}` } : null;
}

/** The text must be the DOI and nothing after it but closing punctuation. */
function asDoi(text: string): Identifier | null {
  const plain = text.trim();
  const found = DOI.exec(plain);
  if (!found || found.index !== 0) return null;
  if (!/^[\s"'`{}|]*$/.test(plain.slice(found[0].length))) return null;
  let doi = found[0].toLowerCase();
  const isOldWiley = doi.includes('(sici)');
  if (!isOldWiley) doi = doi.replace(/[?#].*$/, '');
  doi = trimEnd(doi);
  for (let i = 0; i < 2; i++) doi = trimEnd(doi.replace(PAGE_SUFFIX, ''));
  // One preprint has one DOI. The version is part of the page address.
  const dated = /^10\.(?:1101|64898)\/\d{4}\.\d{2}\.\d{2}\.\d{6,8}/.exec(doi);
  if (dated) doi = dated[0];
  else if (/^10\.1101\/\d{6}v|^10\.48550\/arxiv\./.test(doi)) doi = doi.replace(/v\d{1,3}$/, '');
  if (doi.length > MAX_DOI || !/^10\.\d{4,9}(?:\.\d+)*\/\S+$/.test(doi)) return null;
  return { kind: 'doi', value: doi };
}

/** Removes sentence punctuation, and closing brackets that have no partner. */
function trimEnd(doi: string): string {
  let out = doi;
  for (;;) {
    const last = out.at(-1) ?? '';
    if ('.,;:!?*/&='.includes(last) && last) out = out.slice(0, -1);
    else if (last === ')' && !balanced(out, '(', ')')) out = out.slice(0, -1);
    else if (last === ']' && !balanced(out, '[', ']')) out = out.slice(0, -1);
    else if (last === '>' && !balanced(out, '<', '>')) out = out.slice(0, -1);
    else return out;
  }
}

const balanced = (text: string, open: string, close: string): boolean =>
  text.split(open).length >= text.split(close).length;
