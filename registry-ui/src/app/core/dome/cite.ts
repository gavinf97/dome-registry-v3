import { EntryDetail } from '../api/types';

export interface Citation {
  text: string;
  bibtex: string;
  url: string;
}

/** Cites one version of an entry, so the words a reader saw can be found again. */
export function citation(entry: EntryDetail, origin: string): Citation {
  const url = `${origin}/review/${entry.id}/versions/${entry.version}`;
  const published = entry.publishedAt ? new Date(entry.publishedAt) : null;
  const year = published ? String(published.getUTCFullYear()) : entry.year;
  const title = entry.publication.title || entry.title;
  const doi = entry.publication.doi;
  const text =
    `DOME Registry entry ${entry.id}, version ${entry.version} (${year}). ` +
    `DOME report for "${title}".` +
    (doi ? ` Paper: https://doi.org/${doi}.` : '') +
    ` ${url}`;
  const bibtex = [
    `@misc{dome_${entry.id}_v${entry.version},`,
    `  title        = {DOME report for "${escapeBibtex(title)}"},`,
    `  howpublished = {DOME Registry, entry ${entry.id}, version ${entry.version}},`,
    `  year         = {${year}},`,
    `  url          = {${url}}`,
    `}`,
  ].join('\n');
  return { text, bibtex, url };
}

function escapeBibtex(text: string): string {
  return text.replace(/[{}\\]/g, '').replace(/([&%$#_])/g, '\\$1');
}
