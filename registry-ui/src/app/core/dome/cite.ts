import { EntryDetail, Tombstone } from '../api/types';
import { doiAddress } from './doi';
import { plainLine } from './markdown';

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
  const doi = entry.doiUrl ?? doiAddress(entry.publication.doi);
  const mark = entry.flag?.kind === 'retracted' ? ' [Retracted]' : '';
  const text =
    `DOME Registry entry ${entry.id}, version ${entry.version} (${year}). ` +
    `DOME report for "${title}"${mark}.` +
    (doi ? ` Paper: ${doi}.` : '') +
    ` ${url}`;
  const bibtex = [
    `@misc{dome_${entry.id}_v${entry.version},`,
    `  title        = {DOME report for "${escapeBibtex(title)}"${mark}},`,
    `  howpublished = {DOME Registry, entry ${entry.id}, version ${entry.version}},`,
    `  year         = {${year}},`,
    `  url          = {${url}}`,
    `}`,
  ].join('\n');
  return { text, bibtex, url };
}

/** Cites the address of an entry whose answers were removed, with what stays public about the paper. */
export function removedCitation({ id, publication, removed }: Tombstone, origin: string): string {
  const doi = doiAddress(publication?.doi ?? '');
  return (
    `DOME Registry entry ${id}` +
    (publication?.title ? `, DOME report for "${plainLine(publication.title)}"` : '') +
    ` [Removed ${removed.at.slice(0, 10)}].` +
    (doi ? ` Paper: ${doi}.` : '') +
    ` ${origin}/review/${id}`
  );
}

function escapeBibtex(text: string): string {
  return text.replace(/[{}\\]/g, '').replace(/([&%$#_])/g, '\\$1');
}
