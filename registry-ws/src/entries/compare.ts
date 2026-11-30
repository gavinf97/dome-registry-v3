import { compareDetails } from '../details/read';
import type { Details } from '../details/types';
import type { Publication } from '../models';
import { DOME_FIELD_PATHS, DomeContent } from '../scoring/fields';
import type { FieldDiffDto } from './dto/views';
import { fullContent, fullPublication } from './text';

interface Comparable {
  publication: Partial<Publication>;
  content: Partial<DomeContent>;
  details?: Details;
}

const PUBLICATION_FIELDS = [
  'title',
  'authors',
  'journal',
  'year',
  'doi',
  'pmid',
  'pmcid',
  'tags',
] as const;

/** Every fixed field of a revision as text, in display order. */
export function flatten(source: Comparable | null): Map<string, string> {
  const publication = fullPublication(source?.publication);
  const content = fullContent(source?.content);
  const values = new Map<string, string>();
  for (const field of PUBLICATION_FIELDS) {
    const value = publication[field];
    values.set(`publication/${field}`, Array.isArray(value) ? value.join(', ') : value);
  }
  for (const path of DOME_FIELD_PATHS) {
    const [section, field] = path.split('/') as [keyof DomeContent, string];
    values.set(path, content[section][field] ?? '');
  }
  return values;
}

/** Compares two revisions field by field, then each detail filled on either side. */
export function compareFields(from: Comparable | null, to: Comparable | null): FieldDiffDto[] {
  const before = flatten(from);
  const fixed = [...flatten(to)].map(([path, after]) => {
    const old = before.get(path) ?? '';
    return { path, before: old, after, changed: old !== after };
  });
  return [...fixed, ...compareDetails(from?.details, to?.details)];
}

export function changedPaths(from: Comparable | null, to: Comparable | null): string[] {
  return compareFields(from, to)
    .filter((f) => f.changed)
    .map((f) => f.path);
}
