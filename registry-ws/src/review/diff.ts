import { compareDetails } from '../details/read';
import { Publication, Revision } from '../models';
import { DOME_FIELD_PATHS } from '../scoring/fields';

export interface FieldDiff {
  path: string;
  before: string;
  after: string;
  changed: boolean;
}

const PUBLICATION_FIELDS: readonly (keyof Publication)[] = [
  'title',
  'authors',
  'journal',
  'year',
  'doi',
  'pmid',
  'pmcid',
  'tags',
];

type Side = Pick<Revision, 'publication' | 'content' | 'details'> | null | undefined;

const text = (value: unknown): string =>
  Array.isArray(value)
    ? value.filter((v) => typeof v === 'string').join(', ')
    : typeof value === 'string'
      ? value
      : '';

function read(side: Side, path: string): string {
  const [section, field] = path.split('/') as [string, string];
  const source = section === 'publication' ? side?.publication : side?.content;
  const group = (section === 'publication' ? source : (source as never)?.[section]) as
    Record<string, unknown> | undefined;
  return text(group?.[field]);
}

/**
 * Every named field of the two revisions, in display order, then each detail filled on either side. Unknown
 * fields are left out.
 */
export function diffRevisions(before: Side, after: Side): FieldDiff[] {
  const paths = [...PUBLICATION_FIELDS.map((f) => `publication/${f}`), ...DOME_FIELD_PATHS];
  const fields = paths.map((path) => {
    const [a, b] = [read(before, path), read(after, path)];
    return { path, before: a, after: b, changed: a !== b };
  });
  return [...fields, ...compareDetails(before?.details, after?.details)];
}
