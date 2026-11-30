import { currentDetails, DetailSlot } from './definition';
import { Details, DetailValue } from './types';
import { parseDetail } from './values';

const own = (source: unknown, key: string): unknown =>
  source !== null && typeof source === 'object' && Object.hasOwn(source, key)
    ? (source as Record<string, unknown>)[key]
    : undefined;

/**
 * The details of a stored revision that fit the definition. Values are checked again, because a
 * stored row is not trusted: a link must still be a web address when it is shown. Revisions from
 * before details existed read as empty.
 */
export function fullDetails(stored: unknown): Details {
  const details: Details = {};
  for (const { path, key } of currentDetails().slots) {
    const raw = own(own(stored, path), key);
    if (raw === undefined) continue;
    const parsed = parseDetail(path, key, raw);
    if ('value' in parsed && parsed.value !== null) (details[path] ??= {})[key] = parsed.value;
  }
  return details;
}

/** Every filled detail, in display order. */
export function filledDetails(details: Details): { slot: DetailSlot; value: DetailValue }[] {
  return currentDetails().slots.flatMap((slot) => {
    const value = own(own(details, slot.path), slot.key) as DetailValue | undefined;
    return value === undefined ? [] : [{ slot, value }];
  });
}

function asText(slot: DetailSlot, value: DetailValue | undefined): string {
  if (value === undefined) return '';
  if (Array.isArray(value)) return value.join('\n');
  if (slot.type !== 'yes_no') return String(value);
  const words = String(value).replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface DetailRow {
  path: string;
  before: string;
  after: string;
  changed: boolean;
}

/** Each detail filled on either side, as text. The path has the form `path#key`. */
export function compareDetails(before: unknown, after: unknown): DetailRow[] {
  const [a, b] = [fullDetails(before), fullDetails(after)];
  return currentDetails().slots.flatMap((slot) => {
    const [x, y] = [a, b].map((d) => asText(slot, d[slot.path]?.[slot.key])) as [string, string];
    return x || y ? [{ path: slot.id, before: x, after: y, changed: x !== y }] : [];
  });
}
