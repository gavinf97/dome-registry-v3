export const DETAIL_TYPES = [
  'yes_no',
  'integer',
  'text',
  'text_list',
  'url_list',
  'licence_list',
] as const;
export type DetailType = (typeof DETAIL_TYPES)[number];

/** A yes_no detail holds one of its four words. */
export type DetailValue = string | number | string[];

/** Only what is filled, by path and then by key. */
export type Details = Record<string, Record<string, DetailValue>>;

export interface DetailDefinition {
  key: string;
  type: DetailType;
  label: string;
  help: string;
  v2?: string;
}

export interface DetailsSchema {
  version: string;
  description: string;
  basis: string;
  types: {
    yes_no: { values: string[] };
    integer: { minimum: number; maximum: number };
    text: { maxLength: number };
    text_list: { maxItems: number; maxLength: number };
    url_list: { maxItems: number; maxLength: number; schemes: string[] };
    licence_list: { maxItems: number; maxLength: number };
  };
  groups: { path: string; details: DetailDefinition[] }[];
}

/** The name of a detail in provenance, problems, comparisons and the trail. */
export const detailId = (path: string, key: string): string => `${path}#${key}`;
