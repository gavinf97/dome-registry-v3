import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { EntriesApi } from '../api/entries.api';
import { DetailType, DetailValue, Details, DetailsSchema } from '../api/types';

/** One optional detail, with the answer it belongs to. Its id is `path#key`. */
export interface DetailSlot {
  id: string;
  path: string;
  key: string;
  type: DetailType;
  label: string;
  help: string;
}

export const detailId = (path: string, key: string): string => `${path}#${key}`;

export const isDetail = (id: string): boolean => id.includes('#');

export function splitId(id: string): { path: string; key: string } {
  const at = id.indexOf('#');
  return { path: id.slice(0, at), key: id.slice(at + 1) };
}

export function detailOf(details: Details | undefined, id: string): DetailValue | undefined {
  const { path, key } = splitId(id);
  return details?.[path]?.[key];
}

/** The form a person types: lists have one item on each line. */
export function asText(value: DetailValue | null | undefined): string {
  if (value === null || value === undefined) return '';
  return Array.isArray(value) ? value.join('\n') : String(value);
}

export const YES_NO: { value: string; label: string }[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'not_reported', label: 'Not reported' },
  { value: 'not_applicable', label: 'Not applicable' },
];

export const yesNoLabel = (value: string): string => YES_NO.find((v) => v.value === value)?.label ?? value;

/** Offered beside a licence field. Any other SPDX id can be typed. */
export const COMMON_LICENCES = ['CC-BY-4.0', 'CC0-1.0', 'MIT', 'Apache-2.0', 'BSD-3-Clause', 'GPL-3.0-only'];

export interface LineProblem {
  /** From 1. Nothing when it is about the whole field. */
  line?: number;
  text: string;
}

export interface ParsedDetail {
  value: DetailValue | null;
  problems: LineProblem[];
}

const ok = (value: DetailValue | null): ParsedDetail => ({ value, problems: [] });
const bad = (text: string): ParsedDetail => ({ value: null, problems: [{ text }] });

/** The same rules as the API, so that a half typed value is held back and explained. */
export function parseDetail(type: DetailType, raw: string, types: DetailsSchema['types']): ParsedDetail {
  const text = raw.trim();
  if (!text) return ok(null);
  switch (type) {
    case 'yes_no':
      return types.yes_no.values.includes(text) ? ok(text) : bad('Choose one of the answers.');
    case 'integer': {
      const digits = text.replace(/[\s,]/g, '');
      const value = Number(digits);
      const { minimum, maximum } = types.integer;
      if (!/^\d+$/.test(digits)) return bad('Enter a whole number, without units.');
      return value >= minimum && value <= maximum ? ok(value) : bad(`Enter a number from ${minimum} to ${maximum}.`);
    }
    case 'text': {
      const { maxLength } = types.text;
      return text.length > maxLength ? bad(`Shorten this to ${maxLength} characters or fewer.`) : ok(text);
    }
    case 'text_list':
      return parseLines(raw, types.text_list, () => '');
    case 'url_list':
      return parseLines(raw, types.url_list, (line) =>
        isWebAddress(line) ? '' : 'Enter a full web address that starts with https:// or http://.',
      );
    case 'licence_list':
      return parseLines(raw, types.licence_list, (line) =>
        /^[A-Za-z0-9](?:[A-Za-z0-9.+-]*[A-Za-z0-9+])?$/.test(line) ? '' : 'Use an SPDX id, such as CC-BY-4.0 or MIT.',
      );
  }
}

function parseLines(
  raw: string,
  limits: { maxItems: number; maxLength: number },
  check: (line: string) => string,
): ParsedDetail {
  const problems: LineProblem[] = [];
  const items = new Set<string>();
  raw.split(/\r\n?|\n/).forEach((text, i) => {
    const line = text.trim();
    if (!line) return;
    const problem =
      line.length > limits.maxLength ? `Shorten this to ${limits.maxLength} characters or fewer.` : check(line);
    if (problem) problems.push({ line: i + 1, text: problem });
    else items.add(line);
  });
  if (items.size > limits.maxItems) problems.push({ text: `Give up to ${limits.maxItems} lines.` });
  return { value: items.size ? [...items] : null, problems };
}

/** An address that is safe to show as a link. */
export function isWebAddress(text: string): boolean {
  if (/[\p{C}\s\\]/u.test(text) || !/^https?:\/\/[^/]/i.test(text)) return false;
  try {
    const url = new URL(text);
    return !url.username && !url.password && !/^https?:\/\/[^/?#]*@/i.test(text) && url.hostname.includes('.');
  } catch {
    return false;
  }
}

/** Rows of a comparison, with each detail under its answer. */
export function withDetailsInPlace<T extends { path: string }>(rows: readonly T[]): T[] {
  const details = rows.filter((row) => isDetail(row.path));
  const answers = rows.filter((row) => !isDetail(row.path));
  const known = new Set(answers.map((row) => row.path));
  const under = (path: string): T[] => details.filter((row) => splitId(row.path).path === path);
  return [
    ...answers.flatMap((row) => [row, ...under(row.path)]),
    ...details.filter((row) => !known.has(splitId(row.path).path)),
  ];
}

/** The definition, loaded once. Everything works without it, and then no details are shown. */
const definition = signal<DetailsSchema | null>(null);

const slots = computed(() => {
  const byPath = new Map<string, DetailSlot[]>();
  const byId = new Map<string, DetailSlot>();
  for (const { path, details } of definition()?.groups ?? []) {
    const group = details.map((d) => ({ ...d, path, id: detailId(path, d.key) }));
    byPath.set(path, group);
    for (const slot of group) byId.set(slot.id, slot);
  }
  return { byPath, byId };
});

export const slotById = (id: string): DetailSlot | undefined => slots().byId.get(id);
export const slotsOf = (path: string): readonly DetailSlot[] => slots().byPath.get(path) ?? [];
export const slotCount = (): number => slots().byId.size;
export const detailTypes = (): DetailsSchema['types'] | undefined => definition()?.types;

/** Every slot, in the order of the definition. */
export const allSlots = (): DetailSlot[] => [...slots().byId.values()];

export function setDetailsDefinition(schema: DetailsSchema | null): void {
  definition.set(schema);
}

@Injectable({ providedIn: 'root' })
export class DetailsLoader {
  private readonly api = inject(EntriesApi);
  private loading: Promise<void> | null = null;

  /** Called by each page that shows details. */
  load(): Promise<void> {
    if (definition()) return Promise.resolve();
    return (this.loading ??= firstValueFrom(this.api.detailsSchema())
      .then(setDetailsDefinition, () => undefined)
      .finally(() => (this.loading = null)));
  }
}
