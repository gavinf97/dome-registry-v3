import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type DetailValue = string | number | string[];

interface Limits {
  values?: string[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  maxItems?: number;
  schemes?: string[];
}
interface DetailsFile {
  version: string;
  types: Record<string, Limits>;
  groups: { path: string; details: { key: string; type: string }[] }[];
}

/** From src and from dist the schema is three folders up. In Docker that is /app/schema. */
const FOLDER = join(__dirname, '../../../schema/details');
const current = readFileSync(join(FOLDER, 'CURRENT'), 'utf8').trim();
if (!/^v\d+\.\d+\.\d+$/.test(current)) throw new Error('schema/details/CURRENT is not a version');
const file = JSON.parse(readFileSync(join(FOLDER, current, 'details.json'), 'utf8')) as DetailsFile;

const TYPES = new Map(
  file.groups.flatMap((g) => g.details.map((d) => [`${g.path}/${d.key}`, d.type] as const)),
);
export const DETAIL_COUNT = TYPES.size;

function isLink(value: string, schemes: string[]): boolean {
  try {
    const url = new URL(value);
    return schemes.includes(url.protocol.slice(0, -1)) && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** True when the value has the type and the limits that schema/details gives this detail. */
export function isDetail(path: unknown, key: unknown, value: unknown): value is DetailValue {
  if (typeof path !== 'string' || typeof key !== 'string') return false;
  const type = TYPES.get(`${path}/${key}`);
  if (type === undefined) return false;
  const limit = file.types[type] ?? {};
  const short = (v: unknown): v is string =>
    typeof v === 'string' && v.trim() !== '' && v.length <= (limit.maxLength ?? 0);
  const list = (check: (v: string) => boolean): boolean =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= (limit.maxItems ?? 0) &&
    value.every((v) => short(v) && check(v));
  switch (type) {
    case 'yes_no':
      return typeof value === 'string' && (limit.values ?? []).includes(value);
    case 'integer':
      return (
        Number.isSafeInteger(value) &&
        (value as number) >= (limit.minimum ?? 0) &&
        (value as number) <= (limit.maximum ?? 0)
      );
    case 'text':
      return short(value);
    case 'text_list':
      return list(() => true);
    case 'url_list':
      return list((v) => isLink(v, limit.schemes ?? []));
    case 'licence_list':
      return list((v) => /^[A-Za-z0-9.+-]+$/.test(v));
    default:
      return false;
  }
}
