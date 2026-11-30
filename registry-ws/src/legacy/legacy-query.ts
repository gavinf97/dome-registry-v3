import { BadRequestException } from '@nestjs/common';

export const LEGACY_SORTS = [
  'publication.year',
  'publication.title',
  'publication.authors',
  'score',
  '_id',
] as const;
const FILTERS = ['title', 'authors', 'publication', 'tags', 'all'] as const;

export interface LegacyQuery {
  skip: number;
  limit: number;
  text: string;
  public: boolean;
  isAiGenerated: boolean;
  sort: (typeof LEGACY_SORTS)[number];
  asc: boolean;
  filter: (typeof FILTERS)[number];
}

type Raw = Record<string, unknown>;

function text(raw: Raw, name: string): string | undefined {
  const value = raw[name];
  if (value === undefined || typeof value === 'string') return value;
  throw new BadRequestException(`${name} must be a string`);
}

function whole(raw: Raw, name: string, fallback: number, max: number): number {
  const value = text(raw, name);
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > max)
    throw new BadRequestException(`${name} must be a whole number from 0 to ${max}`);
  return number;
}

function oneOf<T extends string>(raw: Raw, name: string, allowed: readonly T[], fallback: T): T {
  const value = text(raw, name);
  if (value === undefined) return fallback;
  const match = allowed.find((a) => a === value);
  if (!match) throw new BadRequestException(`${name} must be one of: ${allowed.join(', ')}`);
  return match;
}

/**
 * Reads the query of the old list route with its old rules. Unknown parameters are ignored, as
 * before. The AI filter is inverted: `isAiGenerated=false` asks for AI entries. Old clients depend
 * on it, and the new route `/entries?ai=` is the right way round.
 */
export function parseLegacyQuery(raw: Raw): LegacyQuery {
  const search = text(raw, 'text') ?? '';
  if (search.length > 100) throw new BadRequestException('text must be 100 characters or fewer');
  return {
    skip: whole(raw, 'skip', 0, 1_000_000),
    limit: whole(raw, 'limit', 100, 1000),
    text: search.replace(/ +/, ' '),
    public: (text(raw, 'public') ?? 'true') === 'true',
    isAiGenerated: text(raw, 'isAiGenerated') === 'false',
    sort: oneOf(raw, 'sort', LEGACY_SORTS, 'publication.year'),
    asc: (text(raw, 'asc') ?? 'true') === 'true',
    filter: oneOf(raw, 'filter', FILTERS, 'all'),
  };
}
