/** Small checks for answers from other services. Nothing from outside is trusted to have a form. */
export type Json = Record<string, unknown>;

export function parseObject(text: string | null): Json | null {
  if (text === null) return null;
  try {
    return object(JSON.parse(text));
  } catch {
    return null;
  }
}

export const object = (value: unknown): Json | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;

export const array = (value: unknown, max: number): unknown[] =>
  Array.isArray(value) ? value.slice(0, max) : [];

/** Plain text on one line, without control characters. Empty when the value is not text. */
export function line(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return (
    value
      .slice(0, max * 4)
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
      .trim()
  );
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** The five XML entities and numeric ones. Any other is removed, never looked up. */
export function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{0,30}));/gi,
    (_, dec?: string, hex?: string, name?: string) => {
      if (name) return ENTITIES[name] ?? ' ';
      const code = dec ? Number(dec) : parseInt(hex ?? '', 16);
      const allowed =
        code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) && code !== 0x7f;
      return allowed ? String.fromCodePoint(code) : ' ';
    },
  );
}

/** A title without markup and without the full stop Europe PMC adds. */
export function title(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const bare = value
    .slice(0, max * 8)
    .replace(/<(?:mml:annotation|tex-math)\b[^<>]{0,500}>[^<]*<\/[^<>]{1,50}>/gi, ' ')
    .replace(/<\/?[a-z][^<>]{0,500}>/gi, '');
  const text = line(
    decodeEntities(bare).replace(/<\/?(?:i|b|u|em|strong|sub|sup|sc|italic|bold)>/gi, ''),
    max,
  );
  return /[^.]\.$/.test(text) ? text.slice(0, -1).trim() : text;
}
