import { linkify } from './linkify';

/**
 * Reads the Markdown that answers use and gives a tree that Angular renders element by element.
 * Nothing is ever passed on as HTML. Text that is not Markdown keeps its lines.
 */
export interface Inline {
  kind: 'text' | 'strong' | 'em' | 'code' | 'link' | 'sup' | 'sub' | 'br' | 'nothing';
  text?: string;
  href?: string;
  children?: Inline[];
}

export interface Item {
  inline: Inline[];
  blocks: Block[];
}

export type Block =
  | { kind: 'p' | 'heading'; inline: Inline[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Item[] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'rule' };

const ITEM = /^(\s*)(?:([*+\-•◦▪‣])|(\d{1,3})[.)])\s+(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*```/;
const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const MAX_DEPTH = 8;

/** A break that was stored as the two characters `\n`, HTML breaks and tabs. */
function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\\n(?![a-z])/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\t/g, '  ');
}

export function parseMarkdown(text: string): Block[] {
  return blocks(tidy(text).split('\n'), 0);
}

function blocks(lines: readonly string[], depth: number): Block[] {
  const out: Block[] = [];
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length) out.push({ kind: 'p', inline: paragraphInline(paragraph) });
    paragraph = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      i++;
    } else if (FENCE.test(line)) {
      flush();
      const end = lines.findIndex((l, at) => at > i && FENCE.test(l));
      const stop = end < 0 ? lines.length : end;
      out.push({ kind: 'code', text: lines.slice(i + 1, stop).join('\n') });
      i = stop + 1;
    } else if (RULE.test(line)) {
      flush();
      out.push({ kind: 'rule' });
      i++;
    } else if (HEADING.test(line)) {
      flush();
      out.push({ kind: 'heading', inline: inline(HEADING.exec(line)![1]) });
      i++;
    } else if (line.includes('|') && TABLE_LINE.test(lines[i + 1] ?? '') && lines[i + 1].includes('|')) {
      flush();
      let end = i + 2;
      while (end < lines.length && lines[end].includes('|')) end++;
      out.push({ kind: 'table', head: cells(line), rows: lines.slice(i + 2, end).map(cells) });
      i = end;
    } else if (/^\s*>\s?/.test(line) && depth < MAX_DEPTH) {
      flush();
      let end = i;
      while (end < lines.length && /^\s*>\s?/.test(lines[end])) end++;
      const inner = lines.slice(i, end).map((l) => l.replace(/^\s*>\s?/, ''));
      out.push({ kind: 'quote', blocks: blocks(inner, depth + 1) });
      i = end;
    } else if (ITEM.test(line) && depth < MAX_DEPTH) {
      flush();
      const [list, next] = readList(lines, i, depth);
      out.push(list);
      i = next;
    } else {
      paragraph.push(line);
      i++;
    }
  }
  flush();
  return out;
}

/** A list from its first line on. Deeper lines belong to the item above them. */
function readList(lines: readonly string[], from: number, depth: number): [Block, number] {
  const first = ITEM.exec(lines[from])!;
  const indent = first[1].length;
  const ordered = first[3] !== undefined;
  const items: Item[] = [];
  let i = from;
  while (i < lines.length) {
    const match = ITEM.exec(lines[i]);
    // Uneven indents by one space are the same level.
    if (!match || match[1].length < indent || match[1].length > indent + 1) break;
    if ((match[3] !== undefined) !== ordered) break;
    const own: string[] = [match[4]];
    const rest: string[] = [];
    i++;
    while (i < lines.length) {
      const line = lines[i];
      const next = ITEM.exec(line);
      const width = line.length - line.trimStart().length;
      if (!line.trim()) {
        // A blank line ends the item unless something deeper follows.
        const after = lines.slice(i + 1).find((l) => l.trim());
        const deeper = after !== undefined && after.length - after.trimStart().length > indent + 1;
        if (!deeper) break;
        rest.push('');
      } else if (next ? next[1].length > indent + 1 : width > indent || (!rest.length && width >= indent && !starts(line))) {
        if (!next && !rest.length) own.push(line.trim());
        else rest.push(line);
      } else break;
      i++;
    }
    items.push({ inline: paragraphInline(own), blocks: blocks(rest, depth + 1) });
    // Blank lines between items keep one list.
    let peek = i;
    while (peek < lines.length && !lines[peek].trim()) peek++;
    const more = peek < lines.length ? ITEM.exec(lines[peek]) : null;
    if (more && Math.abs(more[1].length - indent) <= 1 && (more[3] !== undefined) === ordered) i = peek;
  }
  return [{ kind: 'list', ordered, start: ordered ? Number(first[3]) : 1, items }, i];
}

const starts = (line: string): boolean => HEADING.test(line) || RULE.test(line) || FENCE.test(line) || /^\s*>/.test(line);

function cells(line: string): Inline[][] {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => inline(cell.trim()));
}

// "Label: content", as DOME Copilot writes it. A label is short and is not an address.
const LABEL = /^([A-Z][A-Za-z0-9 /()'&>-]{1,44}?):(?=\s|$)/;

function paragraphInline(lines: readonly string[]): Inline[] {
  const out: Inline[] = [];
  lines.forEach((raw, i) => {
    if (i) out.push({ kind: 'br' });
    const line = raw.trim();
    const label = LABEL.exec(line);
    if (label && label[1].split(' ').length <= 6) {
      out.push({ kind: 'strong', children: [{ kind: 'text', text: `${label[1]}:` }] });
      out.push(...inline(line.slice(label[0].length)));
    } else out.push(...inline(line));
  });
  return out;
}

const NOTHING = /not enough information is available\.?/i;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', apos: "'", plusmn: '±', le: '≤', ge: '≥', times: '×', alpha: 'α', beta: 'β' };
// The first that fits at a place wins. Lengths are bounded so that odd text stays quick to read.
const TOKEN = new RegExp(
  [
    '\\\\([\\\\`*_{}\\[\\]()#+.!|>~-])', // 1 escape
    '(`{1,2})([^`\\n]{1,400})\\2', // 2, 3 code
    '\\[([^\\[\\]\\n]{1,400})\\]\\((https?:\\/\\/[^\\s()<>]{1,600}(?:\\([^\\s()]{0,80}\\)[^\\s()<>]{0,200})?)\\)', // 4, 5 link
    '\\*\\*(?=\\S)((?:(?!\\*\\*).){1,2000}?)\\*\\*', // 6 strong
    '(?<![\\w_])__(?=\\S)((?:(?!__).){1,800}?)__(?![\\w_])', // 7 strong
    '(?<![\\w*])\\*(?=[^\\s*])([^*\\n]{1,800}?)(?<=\\S)\\*(?![\\w*])', // 8 em
    '(?<![\\w_])_(?=[^\\s_])([^_\\n]{1,800}?)(?<=\\S)_(?![\\w_])', // 9 em
    '<(sup|sub|b|strong|i|em)>([^<]{0,800})<\\/\\10>', // 10, 11 tags
    '&(amp|lt|gt|quot|nbsp|apos|plusmn|le|ge|times|alpha|beta);', // 12 entity
    '\\$(?=[^\\s$])([^$\\n]{0,300}?[\\\\^_{][^$\\n]{0,300}?)\\$', // 13 formula
    '<(https?:\\/\\/[^\\s<>]{1,600})>', // 14 address in angle brackets
  ].join('|'),
  'g',
);

export function inline(text: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  const plain = (part: string): void => {
    // A pair that was never closed is not shown.
    const cleaned = part.replace(/(^|\s)\*\*(?=\S)|(?<=\S)\*\*(?=[\s.,;:]|$)/g, '$1');
    if (cleaned) out.push(...words(cleaned));
  };
  if (depth > 6) return words(text);
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) plain(text.slice(last, m.index));
    last = m.index + m[0].length;
    const inside = (kind: Inline['kind'], part: string): number => out.push({ kind, children: inline(part, depth + 1) });
    if (m[1] !== undefined) out.push({ kind: 'text', text: m[1] });
    else if (m[3] !== undefined) out.push(...code(m[3]));
    else if (m[5] !== undefined) out.push({ kind: 'link', href: m[5], text: m[4] });
    else if (m[6] !== undefined || m[7] !== undefined) inside('strong', m[6] ?? m[7]);
    else if (m[8] !== undefined || m[9] !== undefined) inside('em', m[8] ?? m[9]);
    else if (m[10] !== undefined) {
      const kinds: Record<string, Inline['kind']> = { sup: 'sup', sub: 'sub', b: 'strong', strong: 'strong', i: 'em', em: 'em' };
      inside(kinds[m[10]], m[11]);
    } else if (m[12] !== undefined) out.push({ kind: 'text', text: ENTITIES[m[12]] });
    else if (m[13] !== undefined) out.push({ kind: 'text', text: formula(m[13]) });
    else out.push({ kind: 'link', href: m[14], text: m[14] });
  }
  plain(text.slice(last));
  return out;
}

/** An address in code marks is still worth a link. */
function code(text: string): Inline[] {
  const url = text.trim();
  return /^https?:\/\/[^\s<>"']+$/.test(url) ? [{ kind: 'link', href: url, text: url }] : [{ kind: 'code', text }];
}

function words(text: string): Inline[] {
  return linkify(text).flatMap((part): Inline[] => {
    if (part.href) return [{ kind: 'link', href: part.href, text: part.text }];
    const found = NOTHING.exec(part.text);
    if (!found) return [{ kind: 'text', text: part.text }];
    const end = found.index + found[0].length;
    const parts: Inline[] = [
      { kind: 'text', text: part.text.slice(0, found.index) },
      { kind: 'nothing', text: found[0] },
      ...(end < part.text.length ? words(part.text.slice(end)) : []),
    ];
    return parts.filter((p) => p.text);
  });
}

const COMMANDS: Record<string, string> = {
  times: '×', cdot: '·', pm: '±', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', approx: '≈', sim: '~', infty: '∞', rightarrow: '→', to: '→',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', lambda: 'λ', mu: 'μ', sigma: 'σ', theta: 'θ', eta: 'η', rho: 'ρ', tau: 'τ',
  Delta: 'Δ', Sigma: 'Σ', sum: 'Σ', in: '∈', ldots: '…', dots: '…', sqrt: '√', quad: ' ',
};
const SUPERS: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '+': '⁺', n: 'ⁿ' };

/** Simple formulas in plain characters. Anything else stays as it was written. */
function formula(text: string): string {
  return text
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\^\{?([0-9+\-n]+)\}?/g, (_, digits: string) => [...digits].map((d) => SUPERS[d] ?? d).join(''))
    .replace(/\\([A-Za-z]+)/g, (all, name: string) => COMMANDS[name] ?? all)
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\([%_&#$])/g, '$1')
    .replace(/_\{([^{}]*)\}/g, '_$1');
}

/** The DOI in a text that may hold it as an address or as a Markdown link. */
export function plainDoi(text: string): string {
  return /10\.\d{4,9}\/[^\s\])>"]+/.exec(text)?.[0] ?? text;
}

/** One line of text from a title or a list of authors that came with HTML tags or bold marks. */
export function plainLine(text: string): string {
  return text
    .replace(/<sup>\s*[\d,*†‡§\s]*<\/sup>/gi, '')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s[^<>]{0,200})?>/gi, '')
    .replace(/\*\*/g, '')
    .replace(/&([a-z]+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/\s+/g, ' ')
    .trim();
}
