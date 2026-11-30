import { clean } from '../entries/text';
import { currentDetails, DetailSlot } from './definition';
import { licenceId } from './licences';
import { detailId, DetailsSchema, DetailType, DetailValue } from './types';

/** A checked value. Null means cleared. */
export type ParsedDetail = { value: DetailValue | null } | { problem: string };

type Types = DetailsSchema['types'];
type Parser<T extends DetailType> = (raw: unknown, limits: Types[T]) => ParsedDetail;

const MAX_RAW_ITEMS = 500;
const HIDDEN = /[\p{C}\s\\]/u;

const problem = (text: string): ParsedDetail => ({ problem: text });
const parseYesNo: Parser<'yes_no'> = (raw, { values }) => {
  if (raw === '') return { value: null };
  return typeof raw === 'string' && values.includes(raw)
    ? { value: raw }
    : problem(`Choose one of: ${values.join(', ')}.`);
};

const parseInteger: Parser<'integer'> = (raw, { minimum, maximum }) => {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw))
    return problem('Enter a whole number, without quotes or units.');
  if (raw < minimum || raw > maximum)
    return problem(`Enter a number from ${minimum} to ${maximum}.`);
  return { value: raw === 0 ? 0 : raw };
};

const parseText: Parser<'text'> = (raw, { maxLength }) => {
  if (typeof raw !== 'string') return problem('Enter text.');
  const value = clean(raw);
  if (value.length > maxLength) return problem(`Shorten this to ${maxLength} characters or fewer.`);
  return { value: value || null };
};

/** Cleans each item, drops the empty ones and keeps the first of any that are the same. */
function parseList(
  raw: unknown,
  limits: { maxItems: number; maxLength: number },
  item: (text: string) => string | { problem: string },
  sameAs: (text: string) => string = (text) => text,
): ParsedDetail {
  if (!Array.isArray(raw) || raw.length > MAX_RAW_ITEMS)
    return problem(`Give a list of up to ${limits.maxItems} items.`);
  const kept = new Map<string, string>();
  for (const entry of raw as unknown[]) {
    if (typeof entry !== 'string') return problem('Every item must be text.');
    const text = entry.trim();
    if (!text) continue;
    // Checked before the item is read, so that no long text reaches a pattern or a URL parser.
    if (text.length > limits.maxLength * 2)
      return problem(`Shorten each item to ${limits.maxLength} characters or fewer.`);
    const result = item(text);
    if (typeof result !== 'string') return result;
    if (result.length > limits.maxLength)
      return problem(`Shorten each item to ${limits.maxLength} characters or fewer.`);
    if (result && !kept.has(sameAs(result))) kept.set(sameAs(result), result);
  }
  if (kept.size > limits.maxItems) return problem(`Give up to ${limits.maxItems} items.`);
  return { value: kept.size ? [...kept.values()] : null };
}

const parseTextList: Parser<'text_list'> = (raw, limits) =>
  parseList(raw, limits, (text) => clean(text).replace(/\s+/g, ' '));

/** The address in its standard form, or null. */
export function webAddress(text: string, schemes: readonly string[]): string | null {
  if (HIDDEN.test(text) || !/^https?:\/\/[^/]/i.test(text)) return null;
  try {
    const url = new URL(text);
    const isAllowed = schemes.includes(url.protocol.slice(0, -1));
    const hasCredentials =
      Boolean(url.username || url.password) || /^https?:\/\/[^/?#]*@/i.test(text);
    return isAllowed && !hasCredentials && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

const parseUrlList: Parser<'url_list'> = (raw, limits) =>
  parseList(
    raw,
    limits,
    (text) =>
      webAddress(text, limits.schemes) ?? {
        problem: 'Enter full web addresses that start with https:// or http://, with no password.',
      },
  );

const parseLicenceList: Parser<'licence_list'> = (raw, limits) =>
  parseList(
    raw,
    limits,
    (text) => licenceId(text) ?? { problem: 'Use SPDX licence ids, such as CC-BY-4.0 or MIT.' },
    (id) => id.toLowerCase(),
  );

const PARSERS: { [T in DetailType]: Parser<T> } = {
  yes_no: parseYesNo,
  integer: parseInteger,
  text: parseText,
  text_list: parseTextList,
  url_list: parseUrlList,
  licence_list: parseLicenceList,
};

function parse<T extends DetailType>(type: T, raw: unknown): ParsedDetail {
  return PARSERS[type](raw, currentDetails().schema.types[type]);
}

export const findSlot = (path: string, key: string): DetailSlot | undefined =>
  currentDetails().byId.get(detailId(path, key));

/** Checks one value against its definition and puts it into its normal form. */
export function parseDetail(path: string, key: string, raw: unknown): ParsedDetail {
  const slot = findSlot(path, key);
  if (!slot) return problem('There is no detail with this name.');
  return raw === null ? { value: null } : parse(slot.type, raw);
}
