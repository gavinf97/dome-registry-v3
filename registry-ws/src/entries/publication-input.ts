import type { Publication } from '../models';
import type { Resolved } from '../seams';
import type { PublicationInputDto } from './dto/inputs';
import { clean, cleanTags } from './text';

const TEXT = ['title', 'authors', 'year', 'doi', 'pmid', 'pmcid'] as const;
const IDENTIFIERS = ['doi', 'pmid', 'pmcid'] as const;

/**
 * Applies the fields a person may set. The journal is not one of them. Identifiers are stored in
 * their normal form when they have one.
 */
export function mergePublication(
  current: Publication,
  input: PublicationInputDto | undefined,
  normalise: (p: Publication) => Resolved['normalised'],
): Publication {
  if (!input) return current;
  const next: Publication = { ...current };
  for (const field of TEXT) {
    const value = input[field];
    if (value !== undefined) next[field] = clean(value);
  }
  if (input.tags !== undefined) next.tags = cleanTags(input.tags);
  const normal = normalise(next);
  for (const field of IDENTIFIERS) next[field] = normal[field] ?? next[field];
  return next;
}

/** Details found for an identifier, with a person's text preferred for everything but identifiers. */
export function mergeResolved(
  found: Publication,
  input: PublicationInputDto | undefined,
): Publication {
  const next: Publication = { ...found, tags: cleanTags(found.tags) };
  for (const field of ['title', 'authors', 'year'] as const) {
    const value = input?.[field];
    if (value && clean(value)) next[field] = clean(value);
  }
  if (input?.tags?.length) next.tags = cleanTags(input.tags);
  return next;
}
