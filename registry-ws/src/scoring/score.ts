import { DOME_FIELDS, DOME_SECTIONS, DomeSection } from './fields';

/** Change this whenever the rule below changes. It is stored beside every score. */
export const SCORE_VERSION = 1;
export const SCORE_MAX = 21;

/**
 * Answers that mean "nothing was reported". Compared after trimming, lower case, single spaces and
 * removing slashes, full stops and final punctuation. "No" is an answer and is not in the list.
 */
const MISSING = new Set([
  '',
  '-',
  '?',
  'blank',
  'data not available',
  'empty',
  'inaccessible',
  'information not available',
  'missing',
  'na',
  'nd',
  'nil',
  'none',
  'none provided',
  'not applicable',
  'not applicable here',
  'not apllicable',
  'not assessed',
  'not available',
  'not availble',
  'not collected',
  'not covered',
  'not defined',
  'not determined',
  'not disclosed',
  'not discussed',
  'not enough information is available',
  'not evaluated',
  'not explicitly stated',
  'not given',
  'not identified',
  'not in scope',
  'not in the dataset',
  'not included',
  'not known',
  'not mentioned',
  'not provided',
  'not recorded',
  'not relevant',
  'not reported',
  'not specifed',
  'not specified',
  'not stated',
  'null',
  'out of scope',
  'redacted',
  'tba',
  'tbd',
  'unavailable',
  'unclear',
  'undef',
  'undefined',
  'undetermined',
  'unidentified',
  'unknown',
  'unkown',
  'unspecified',
  'value not available',
  'void',
  'withheld',
]);

export function isReported(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const text = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[/.]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s!;:,]+$/, '')
    .trim();
  return !MISSING.has(text);
}

export interface DomeScore {
  version: number;
  total: number;
  max: number;
  sections: Record<DomeSection, { done: number; skip: number }>;
}

/** The one score function. Only the 21 named fields count, whatever else a document holds. */
export function computeScore(content: unknown): DomeScore {
  const source = (content ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const sections = {} as DomeScore['sections'];
  let total = 0;
  for (const section of DOME_SECTIONS) {
    const fields = DOME_FIELDS[section];
    const done = fields.filter((field) => isReported(source[section]?.[field])).length;
    sections[section] = { done, skip: fields.length - done };
    total += done;
  }
  return { version: SCORE_VERSION, total, max: SCORE_MAX, sections };
}
