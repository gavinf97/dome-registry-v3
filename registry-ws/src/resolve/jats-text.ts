import { decodeEntities } from './json';

/** Parts of a paper that hold no method text, or hold personal details. */
const SKIP = new Set([
  'ref-list',
  'contrib-group',
  'author-notes',
  'ack',
  'bio',
  'email',
  'journal-meta',
  'permissions',
  'history',
  'pub-history',
  'funding-group',
  'custom-meta-group',
  'article-id',
  'article-categories',
  'article-version',
  'article-version-alternatives',
  'pub-date',
  'volume',
  'issue',
  'elocation-id',
  'fpage',
  'lpage',
  'related-article',
  'counts',
  'tex-math',
  'annotation',
  'object-id',
  'self-uri',
  'aff',
  'supplementary-material',
  'processing-meta',
]);
const BLOCK = new Set([
  'p',
  'title',
  'article-title',
  'subtitle',
  'sec',
  'abstract',
  'body',
  'back',
  'caption',
  'label',
  'list-item',
  'tr',
  'disp-formula',
  'fig',
  'table-wrap',
  'boxed-text',
  'def',
  'term',
  'kwd',
  'subject',
]);
const CELL = new Set(['td', 'th']);
const MAX_DEPTH = 400;
export const MAX_TEXT = 600_000;

/**
 * The readable text of a JATS article. This is a scanner and not an XML parser: it has no document
 * type, so there are no entities to define, expand or fetch. The document type and processing
 * instructions are stepped over, and the work grows in step with the length of the input.
 */
export function jatsToText(xml: string, maxText = MAX_TEXT): string | null {
  const out: string[] = [];
  let size = 0;
  let at = 0;
  /** Names of open elements, and the depth at which skipping began. */
  const open: string[] = [];
  let skipFrom = -1;
  let sawArticle = false;

  const push = (text: string) => {
    if (size >= maxText || skipFrom >= 0) return;
    out.push(text);
    size += text.length;
  };

  while (at < xml.length && size < maxText) {
    const lt = xml.indexOf('<', at);
    if (lt < 0) break;
    if (lt > at) push(decodeEntities(xml.slice(at, lt)).replace(/\s+/g, ' '));
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end < 0) return null;
      at = end + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end < 0) return null;
      push(xml.slice(lt + 9, end).replace(/\s+/g, ' '));
      at = end + 3;
    } else if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      if (end < 0) return null;
      at = end + 2;
    } else if (xml.startsWith('<!', lt)) {
      const end = endOfDoctype(xml, lt);
      if (end < 0) return null;
      at = end;
    } else {
      const end = endOfTag(xml, lt);
      if (end < 0) return null;
      const closing = xml.charCodeAt(lt + 1) === 47;
      const name = tagName(xml, closing ? lt + 2 : lt + 1);
      const selfClosing = xml.charCodeAt(end - 2) === 47;
      at = end;
      if (!name) continue;
      if (name === 'article') sawArticle = true;
      if (closing) {
        const depth = open.lastIndexOf(name);
        if (depth >= 0) {
          open.length = depth;
          if (skipFrom >= depth) skipFrom = -1;
        }
        if (BLOCK.has(name)) push('\n');
        else if (CELL.has(name)) push('\t');
      } else if (!selfClosing) {
        if (open.length >= MAX_DEPTH) return null;
        if (skipFrom < 0 && SKIP.has(name)) skipFrom = open.length;
        open.push(name);
        if (BLOCK.has(name)) push('\n');
      } else if (name === 'break') push(' ');
    }
  }
  if (!sawArticle) return null;
  const text = out
    .join('')
    .replace(/[^\S\n\t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\t+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    // Addresses also appear in running text.
    .replace(/[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g, '[address removed]')
    .trim()
    .slice(0, maxText);
  return text.length > 0 ? text : null;
}

/** Past the end of the document type, with or without an internal subset. */
function endOfDoctype(xml: string, from: number): number {
  let quote = '';
  let inside = false;
  for (let i = from + 2; i < xml.length; i++) {
    const c = xml[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[') inside = true;
    else if (c === ']') inside = false;
    else if (c === '>' && !inside) return i + 1;
  }
  return -1;
}

/** Past the ">" of a tag. A ">" inside a quoted attribute does not count. */
function endOfTag(xml: string, from: number): number {
  let quote = '';
  for (let i = from + 1; i < xml.length; i++) {
    const c = xml[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i + 1;
  }
  return -1;
}

/** The element name without its prefix, so mml:annotation and annotation are one name. */
function tagName(xml: string, from: number): string {
  let end = from;
  while (end < xml.length && end - from < 80 && /[A-Za-z0-9:_.-]/.test(xml[end]!)) end++;
  const full = xml.slice(from, end);
  return full.slice(full.indexOf(':') + 1).toLowerCase();
}
