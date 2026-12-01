import { FoundPublication, Publication, Resolved } from '../api/types';
import { PUBLICATION_LABELS } from '../dome/fields';

type Field = FoundPublication['field'];
export type Fill = Partial<Pick<Publication, Field>>;

const letters = (text: string): string =>
  text
    .replace(/<[^>]+>/g, '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** True when two titles are of the same paper. Case, marks and a subtitle may differ. */
export function sameTitle(a: string, b: string): boolean {
  const [x, y] = [letters(a), letters(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (short.length >= 30 && long.startsWith(short)) return true;
  const [p, q] = [new Set(x.split(' ')), new Set(y.split(' '))];
  const shared = [...p].filter((w) => q.has(w)).length;
  return Math.min(p.size, q.size) >= 5 && shared / new Set([...p, ...q]).size >= 0.85;
}

export interface Plan {
  /** Goes into the empty fields. */
  fill: Fill;
  /** An identifier that was printed and could not be confirmed. The person decides. */
  unsure: { field: 'doi' | 'pmid' | 'pmcid'; value: string } | null;
}

/**
 * What to put into the empty publication fields. An identifier is used only when the record behind
 * it has the title of this paper, because the identifier decides who reviews the entry.
 */
export async function planFill(
  found: readonly FoundPublication[],
  now: Partial<Publication>,
  resolve: (identifier: string) => Promise<Resolved | null>,
): Promise<Plan> {
  const value = (field: Field): string => found.find((f) => f.field === field)?.value.trim() ?? '';
  const fill: Fill = {};
  const put = (field: Field, text: string | undefined): void => {
    if (text?.trim() && !(now[field] ?? '').trim()) fill[field] = text.trim();
  };
  let unsure: Plan['unsure'] = null;
  const title = (now.title ?? '').trim() || value('title');
  if (!now.doi && !now.pmid && !now.pmcid) {
    const id = (['doi', 'pmid', 'pmcid'] as const).find((field) => value(field));
    if (id) {
      const record = title ? await resolve(value(id)) : null;
      if (record && sameTitle(record.publication.title, title)) {
        // The record is the better source for what it holds.
        for (const field of ['title', 'authors', 'year', 'doi', 'pmid', 'pmcid'] as const) put(field, record.publication[field]);
        put(id, value(id));
      } else unsure = { field: id, value: value(id) };
    }
  }
  for (const field of ['title', 'authors', 'year'] as const) if (!fill[field]) put(field, value(field));
  return { fill, unsure };
}

/** What was filled, in words, and an identifier that the person has to decide about. */
export interface FillOutcome {
  filled: string[];
  unsure: Plan['unsure'];
}

export const filledNames = (fill: Fill): string[] => Object.keys(fill).map((key) => PUBLICATION_LABELS[key] ?? key);
