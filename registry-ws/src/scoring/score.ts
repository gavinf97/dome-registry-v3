import { DOME_FIELDS, DOME_SECTIONS, DomeSection } from './fields';

/** Change this whenever the rule below changes. It is stored beside every score. */
export const SCORE_VERSION = 2;
export const SCORE_MAX = 21;

/**
 * Answers that mean "nothing was reported". Compared after trimming, lower case, single spaces and
 * removing slashes, full stops and final punctuation. "No" alone is an answer and is not in the list.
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

/** Words that some tools write where the paper gives nothing. Any of these makes a part empty. */
const NOTHING =
  /^(?:there (?:is|was) )?(?:not enough|no|insufficient)(?: (?:explicit|specific|clear|further|additional|relevant|detailed))? (?:information|details?|mention)\b.{0,160}$/;
/** A sentence whose whole point is that the paper does not say. */
const DOES_NOT_SAY =
  /^(?:however )?(?:(?:the|this) )?(?:provided |given |available )?(?:text|paper|study|article|manuscript|context|authors?|information|excerpt|document|publication|it)\b.{0,60}?\b(?:does|do|did|is|are|was|were|has|have)(?: not|n't)(?: \w+ly)?(?: been)? (?:report|provide|specif|mention|state|give|describe|discuss|disclose|detail|contain|include|indicate|available|explicit)/;
const NOT_SAID =
  /^.{0,80}\b(?:is|are|was|were) not (?:\w+ly )?(?:reported|provided|specified|mentioned|stated|given|described|discussed|disclosed|detailed|indicated)(?: (?:in|by|for) (?:the|this) .{0,60})?$/;
const NOT_IN_TEXT =
  /^not (?:\w+ly )?(?:reported|provided|specified|mentioned|stated|noted|given|described|discussed|disclosed|detailed|available)(?: (?:in|by|from))? (?:the )?(?:text|paper|article|study|manuscript|publication)$/;
/** The same as "No", in a sentence. */
const IS_NOT = /^.{0,80}\b(?:is|are|was|were) not (?:\w+ly )?available$/;
const UNSAID = /^(?:unclear|unknown|unspecified|undetermined)\b.{0,20}$/;
/** A label such as "Parameter Count (p):". An address has two slashes after its colon. */
const LABEL = /^[^:|?]{1,70}:(?!\/\/)\s*|^are the raw evaluation logs available\?\s*/i;

const plainly = (text: string): string =>
  text
    .replace(/[/.]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s!;:,]+$/, '')
    .trim();

type Part = 'empty' | 'nothing' | 'no' | 'said';

function kindOf(part: string): Part {
  let text = part.replace(/^[\s\-*\u2022]+|^\d{1,2}[.)]\s+/g, '').trim();
  const whole = plainly(text);
  if (!whole) return 'empty';
  if (MISSING.has(whole) || NOTHING.test(whole)) return 'nothing';
  for (let label = LABEL.exec(text); label; label = LABEL.exec(text)) {
    const rest = text.slice(label[0].length);
    if (rest === text) break;
    text = rest;
  }
  const value = plainly(text.replace(/^[\s\-*]+/, ''));
  if (!value) return 'empty';
  if (value === 'no' || value === 'not performed' || IS_NOT.test(value)) return 'no';
  const after = /^no\b[\s\-+,(]*/.exec(value);
  if (after && kindOf(value.slice(after[0].length)) === 'nothing') return 'nothing';
  const empty =
    MISSING.has(value) || NOTHING.test(value) || UNSAID.test(value) || NOT_IN_TEXT.test(value);
  return empty || DOES_NOT_SAY.test(value) || NOT_SAID.test(value) ? 'nothing' : 'said';
}

/** "No" with nothing beside it says that the method has no such part, so it answers the question. */
const NO_ANSWERS = new Set(['optimization/meta']);

/**
 * True when a field holds an answer. A field that is filled only with words such as "Not enough
 * information is available" is not reported, also when they stand behind the labels that a tool
 * was told to use. A keyword rule, kept until a newer schema asks in a way that needs none.
 */
export function isReported(value: unknown, path?: string): boolean {
  if (typeof value !== 'string') return false;
  const text = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[`_*#]+/g, ' ');
  if (MISSING.has(plainly(text))) return false;
  const kinds = text
    .split(/\n|\s\|\s|(?<=[a-z)\]"])\.(?=\s)/)
    .map(kindOf)
    .filter((kind) => kind !== 'empty');
  if (!kinds.length || kinds.includes('said')) return kinds.includes('said');
  return kinds.includes('no') && (!kinds.includes('nothing') || NO_ANSWERS.has(path ?? ''));
}

export interface DomeScore {
  version: number;
  total: number;
  max: number;
  sections: Record<DomeSection, { done: number; skip: number }>;
}

/** False for a score that an older rule gave, and for a row without one. */
export const isCurrent = (score: unknown): score is DomeScore => {
  const stored = score as Partial<DomeScore> | null | undefined;
  return Boolean(stored?.sections) && stored?.version === SCORE_VERSION;
};

/** The fields that the score does not count, so that a page never needs a rule of its own. */
export function unreported(content: unknown): string[] {
  const source = (content ?? {}) as Record<string, Record<string, unknown> | undefined>;
  return DOME_SECTIONS.flatMap((section) =>
    DOME_FIELDS[section]
      .filter((field) => !isReported(source[section]?.[field], `${section}/${field}`))
      .map((field) => `${section}/${field}`),
  );
}

/** The one score function. Only the 21 named fields count, whatever else a document holds. */
export function computeScore(content: unknown): DomeScore {
  const source = (content ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const sections = {} as DomeScore['sections'];
  let total = 0;
  for (const section of DOME_SECTIONS) {
    const fields = DOME_FIELDS[section];
    const done = fields.filter((field) =>
      isReported(source[section]?.[field], `${section}/${field}`),
    ).length;
    sections[section] = { done, skip: fields.length - done };
    total += done;
  }
  return { version: SCORE_VERSION, total, max: SCORE_MAX, sections };
}
