/**
 * Reads what a person typed in the search box. The matching rules follow DOME Observatory.
 *
 * Every pattern works in JavaScript, with the `u` flag, and in MongoDB 4.2, so that the lists in
 * memory and the lists from the database agree.
 */
import { parseIdentifier } from '../resolve/identifiers';
import { spellingsOf } from './search-synonyms';

export interface Pattern {
  source: string;
  flags: '' | 'i';
}
/** One thing a search asks for. Any of the ways will do, and a way needs all of its patterns. */
export type Term = Pattern[][];

export interface WordSearch {
  terms: Term[];
  /** The words as typed and nothing else. */
  whole?: Pattern;
  /** The words as typed, next to each other. */
  phrase?: Pattern;
  /** Names with initials, such as "Jumper J". */
  authors: Pattern[];
  /** Names guessed from two or three words, such as "John Jumper". */
  possibleAuthors: Pattern[];
}
export interface IdentifierSearch {
  field: 'doi' | 'pmid' | 'pmcid' | 'shortid';
  pattern: Pattern;
}
export interface Search {
  identifiers: IdentifierSearch[];
  words?: WordSearch;
  /** Each word anywhere, also inside another word. For when nothing else is found. */
  literal: WordSearch;
  /** Spellings that were added to the search. */
  also: string[];
}

const MAX_TERMS = 8;
/** Up to this length a word is matched whole, so that "cat" does not find "category". */
const SHORT = 3;
const SMALL_WORDS = new Set(
  'a an and as at by for from in into is of on or the to via with'.split(' '),
);

const LETTER = '[\\p{L}\\p{N}]';
const START = `(?<!${LETTER})`;
const END = `(?!${LETTER})`;
/** Between two words: a space, a hyphen, a comma or nothing. Never a new line. */
const GAP = '[^\\p{L}\\p{N}\\n]';
const ACRONYM = /^[A-Z][A-Z0-9-]{1,5}$/;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const anyCase = (source: string): Pattern => ({ source, flags: 'i' });

const wordsIn = (text: string): string[] => text.split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);
const isSmall = (word: string): boolean => SMALL_WORDS.has(word.toLowerCase());

/** The last word of a term, which may go on: "predict" finds "prediction" and "forests" "forest". */
function ending(word: string, isOpen: boolean): string {
  if (isOpen) return escape(word);
  if (/^\d+$/.test(word)) return word + END;
  let stem = word;
  if (word.length > SHORT + 1 && /ies$/i.test(word)) return `${escape(word.slice(0, -3))}(?:y|ies)`;
  if (word.length > SHORT && /[^siu]s$/i.test(word)) stem = word.slice(0, -1);
  return stem.length > SHORT ? escape(stem) : `${escape(stem)}(?:e?s)?\\d*${END}`;
}

/** Words next to each other. "alpha fold", "alpha-fold" and "AlphaFold" are the same. */
function together(words: string[], isOpen = false): string {
  const last = words.length - 1;
  return words
    .map((word, i) => {
      if (i === last) return ending(word, isOpen);
      // "of ten" is not "often".
      const least = isSmall(word) || isSmall(words[i + 1]!) ? 1 : 0;
      return `${escape(word)}${GAP}{${least},3}`;
    })
    .join('');
}

/** These words and no others. */
const only = (words: string[]): Pattern =>
  anyCase(`^${GAP}*${words.map(escape).join(`${GAP}{0,3}`)}${GAP}*$`);

function spelling(text: string): Pattern {
  // In any case, ANN would find a person and SOM the beginning of "somatic".
  if (ACRONYM.test(text)) return { source: `${START}${escape(text)}s?${END}`, flags: '' };
  return anyCase(START + together(wordsIn(text)));
}

interface Token {
  text: string;
  words: string[];
  isOpen: boolean;
  isQuoted: boolean;
}

function tokensOf(q: string): Token[] {
  const tokens: Token[] = [];
  for (const [, quoted, bare] of q.replace(/[\u201c\u201d]/g, '"').matchAll(/"([^"]+)"|(\S+)/g)) {
    const text = (quoted ?? bare ?? '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu, '');
    const words = wordsIn(text);
    // A star asks for the beginning of a word, as in "neuro*".
    const isOpen = /\p{L}\*$/u.test(quoted ?? bare ?? '');
    if (words.length) tokens.push({ text, words, isOpen, isQuoted: quoted !== undefined });
  }
  return tokens;
}

/** The words that must be found. Words that are the name of a method also match its spellings. */
function termsOf(tokens: Token[]): { terms: Term[]; also: string[] } {
  const asked = tokens.filter(
    ({ text, isQuoted }) => isQuoted || (text.length > 1 && !isSmall(text)),
  );
  const useful = (asked.length ? asked : tokens.filter((t) => t.text.length > 1)).slice(
    0,
    MAX_TERMS,
  );
  const typed = ({ words, isOpen }: Token): Pattern => anyCase(START + together(words, isOpen));
  const terms: Term[] = [];
  const also: string[] = [];
  for (let i = 0; i < useful.length;) {
    let length = useful.length - i;
    let others: string[] = [];
    for (; length > 0; length--) {
      const run = useful.slice(i, i + length);
      if (run.some((t) => t.isOpen)) continue;
      const name = run.map((t) => t.text).join(' ');
      others = spellingsOf(name);
      if (!others.length && /[^s]s$/i.test(name)) others = spellingsOf(name.slice(0, -1));
      if (others.length) break;
    }
    const run = useful.slice(i, i + Math.max(length, 1));
    terms.push([run.map(typed), ...others.map((o) => [spelling(o)])]);
    also.push(...others);
    i += run.length;
  }
  return { terms, also: [...new Set(also)] };
}

const letters = (text: string): string => text.replace(/[^\p{L}]/gu, '');
const isInitial = (text: string): boolean => letters(text).length === 1 || /\p{L}\./u.test(text);
const isInitials = (text: string): boolean =>
  isInitial(text) || /^\p{Lu}{2,4}$/u.test(letters(text));

/** Authors are stored as "Jumper J", and people type the name in every other way too. */
function authorsOf(q: string): Pick<WordSearch, 'authors' | 'possibleAuthors'> {
  const none = { authors: [], possibleAuthors: [] };
  const parts = q.trim().replace(/,/g, ' ').split(/\s+/);
  if (parts.length < 2 || parts.length > 4) return none;
  if (!parts.every((p) => /^\p{L}[\p{L}'\u2019.-]*$/u.test(p)) || parts.every(isInitials))
    return none;
  const author = (surname: string[], initials: string[]): Pattern =>
    anyCase(
      `${START}${surname.map(escape).join('[^\\S\\n]+')},?[^\\S\\n]+` +
        `${initials.map(letters).join('[.-]?')}[\\p{L}.-]{0,4}(?!\\p{L})`,
    );
  const first = parts.findIndex(isInitials);
  if (first > 0 && parts.slice(first).every(isInitials))
    return { ...none, authors: [author(parts.slice(0, first), parts.slice(first))] };
  const name = parts.findIndex((p) => !isInitial(p));
  if (name > 0 && !parts.slice(name).some(isInitials))
    return { ...none, authors: [author(parts.slice(name), parts.slice(0, name))] };
  if (first >= 0 || parts.length > 3 || parts.some(isSmall)) return none;
  const initial = (part: string): string[] => [part.slice(0, 1)];
  const [one, two, three] = parts as [string, string, string?];
  return {
    ...none,
    possibleAuthors: three
      ? [author([three], initial(one)), author([two, three], initial(one))]
      : [author([two], initial(one)), author([one], initial(two))],
  };
}

function identifiersOf(q: string): IdentifierSearch[] {
  const found: IdentifierSearch[] = [];
  const id = parseIdentifier(q);
  if (id && id.kind !== 'ppr')
    found.push({ field: id.kind, pattern: anyCase(START + escape(id.value) + END) });
  if (/^[0-9a-z]{10}$/i.test(q))
    found.push({ field: 'shortid', pattern: anyCase(`^${escape(q)}$`) });
  return found;
}

/** Undefined when nothing was typed. */
export function readSearch(q: string | undefined): Search | undefined {
  const text = (q ?? '').trim();
  if (!text) return undefined;
  const tokens = tokensOf(text);
  const { terms, also } = termsOf(tokens);
  const all = tokens.flatMap((t) => t.words);
  return {
    identifiers: identifiersOf(text),
    ...(terms.length
      ? {
          words: {
            terms,
            whole: only(all),
            phrase: anyCase(START + together(all, tokens.at(-1)?.isOpen)),
            ...authorsOf(text),
          },
        }
      : {}),
    literal: {
      terms: text
        .split(/\s+/)
        .slice(0, MAX_TERMS)
        .map((word) => [[anyCase(escape(word))]]),
      authors: [],
      possibleAuthors: [],
    },
    also,
  };
}

/** How well an entry matches, best first. */
export const RANK = {
  same: 1,
  titlePhrase: 2,
  title: 3,
  publication: 4,
  possibleAuthor: 5,
  answerPhrase: 6,
  anywhere: 7,
} as const;
/** From here on only the answers hold what was typed. */
export const ANSWER_RANK = RANK.answerPhrase;
