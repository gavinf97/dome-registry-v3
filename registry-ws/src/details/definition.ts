import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOME_FIELD_PATHS } from '../scoring/fields';
import { DETAIL_TYPES, DetailDefinition, detailId, DetailsSchema } from './types';

/** From src and from dist the schema folder is three folders up. In Docker that is /app/schema. */
export const DETAILS_FOLDER = join(__dirname, '../../../schema/details');

export interface DetailSlot extends DetailDefinition {
  id: string;
  path: string;
}

export interface CurrentDetails {
  schema: DetailsSchema;
  /** Every detail, in display order. */
  slots: readonly DetailSlot[];
  byId: ReadonlyMap<string, DetailSlot>;
}

const wrong = (what: string): Error => new Error(`schema/details is not valid: ${what}`);

function checkLimits(types: DetailsSchema['types'] | undefined): void {
  const whole = (value: unknown, name: string): void => {
    if (!Number.isSafeInteger(value) || (value as number) < 0) throw wrong(name);
  };
  if (!types) throw wrong('types');
  for (const name of DETAIL_TYPES) if (!types[name]) throw wrong(`types.${name}`);
  whole(types.integer.minimum, 'integer.minimum');
  whole(types.integer.maximum, 'integer.maximum');
  whole(types.text.maxLength, 'text.maxLength');
  for (const name of ['text_list', 'url_list', 'licence_list'] as const) {
    whole(types[name].maxItems, `${name}.maxItems`);
    whole(types[name].maxLength, `${name}.maxLength`);
  }
  const { values } = types.yes_no;
  if (values?.length !== 4 || !values.every((v) => /^[a-z_]+$/.test(v))) throw wrong('yes_no');
  const { schemes } = types.url_list;
  if (!schemes?.length || schemes.some((s) => s !== 'https' && s !== 'http'))
    throw wrong('url_list.schemes');
}

/** Refuses a definition that does not fit the 21 answers, so a mistake stops the service at boot. */
export function checkDefinition(schema: DetailsSchema): CurrentDetails {
  checkLimits(schema.types);
  const byId = new Map<string, DetailSlot>();
  const paths = new Set<string>();
  for (const { path, details } of schema.groups) {
    if (!DOME_FIELD_PATHS.includes(path) || paths.has(path)) throw wrong(`path ${path}`);
    paths.add(path);
    for (const detail of details) {
      const id = detailId(path, detail.key);
      const isOdd = !/^[a-z][A-Za-z0-9]{0,59}$/.test(detail.key) || detail.key in {};
      if (isOdd || byId.has(id)) throw wrong(`key ${id}`);
      if (!DETAIL_TYPES.includes(detail.type)) throw wrong(`type of ${id}`);
      byId.set(id, { ...detail, id, path });
    }
  }
  return { schema, slots: [...byId.values()], byId };
}

export function loadDetails(folder = DETAILS_FOLDER): CurrentDetails {
  const name = readFileSync(join(folder, 'CURRENT'), 'utf8').trim();
  if (!/^v\d+\.\d+\.\d+$/.test(name)) throw wrong('CURRENT');
  const text = readFileSync(join(folder, name, 'details.json'), 'utf8');
  const schema = JSON.parse(text) as DetailsSchema;
  if (`v${schema.version}` !== name) throw wrong('version');
  return checkDefinition(schema);
}

let current: CurrentDetails | undefined;

/** The definition in use. Read from disk once. */
export const currentDetails = (): CurrentDetails => (current ??= loadDetails());
