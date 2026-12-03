import { isOrcid } from '../accounts/orcid';
import type { Publication } from '../models';
import { DOME_FIELDS, DOME_SECTIONS, DomeContent } from '../scoring/fields';

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Trims, and removes control characters other than line breaks and tabs. */
export function clean(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]/gu, '')
    .trim();
}

export const cleanTags = (tags: readonly string[]): string[] => [
  ...new Set(tags.map(clean).filter(Boolean)),
];

/** A stored publication with every field present. Imports may lack some. */
export function fullPublication(stored: Partial<Publication> | undefined): Publication {
  const p = stored ?? {};
  return {
    title: asText(p.title),
    authors: asText(p.authors),
    journal: asText(p.journal),
    year: asText(p.year),
    doi: asText(p.doi),
    pmid: asText(p.pmid),
    pmcid: asText(p.pmcid),
    tags: Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === 'string') : [],
  };
}

/** The author ORCID iDs stored with a publication. Never typed by a person. */
export function authorOrcidsOf(stored: Partial<Publication> | undefined): string[] {
  const ids = stored?.authorOrcids;
  return Array.isArray(ids) ? ids.filter((id) => isOrcid(id)) : [];
}

/** The publication with these author iDs, or without the field when there are none. */
export function withAuthorOrcids(publication: Publication, ids: readonly string[]): Publication {
  const rest = { ...publication };
  delete rest.authorOrcids;
  return ids.length ? { ...rest, authorOrcids: [...ids] } : rest;
}

/** Every field present, and the author iDs kept for the next revision. Not for views. */
export function storedPublication(stored: Partial<Publication> | undefined): Publication {
  return withAuthorOrcids(fullPublication(stored), authorOrcidsOf(stored));
}

/** The 21 answers and nothing else. */
export function fullContent(stored: Partial<DomeContent> | undefined): DomeContent {
  const content = {} as DomeContent;
  for (const s of DOME_SECTIONS)
    content[s] = Object.fromEntries(DOME_FIELDS[s].map((f) => [f, asText(stored?.[s]?.[f])]));
  return content;
}

/** Escapes text from a person before it is used in a regular expression. */
export const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
