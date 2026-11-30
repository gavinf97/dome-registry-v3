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

/** The 21 answers and nothing else. */
export function fullContent(stored: Partial<DomeContent> | undefined): DomeContent {
  const content = {} as DomeContent;
  for (const s of DOME_SECTIONS)
    content[s] = Object.fromEntries(DOME_FIELDS[s].map((f) => [f, asText(stored?.[s]?.[f])]));
  return content;
}

/** Escapes text from a person before it is used in a regular expression. */
export const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
