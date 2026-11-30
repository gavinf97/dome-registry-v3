/** Control characters, line separators and invisible marks, such as those that change direction. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;
/** Mail programs turn these into links, and an email holds one link: ours. */
const LINKS =
  /\b[a-z][a-z0-9+.-]*:\/\/\S*|\b(?:www\.|mailto:)\S*|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/\S*/gi;

/** One line of text that is safe in a subject and in a body. */
export function cleanText(value: unknown, max = 160): string {
  if (typeof value !== 'string') return '';
  const text = value
    .slice(0, 2000)
    .replace(UNSAFE, ' ')
    .replace(LINKS, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`;
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c]!);

/** Exactly one address. Lists, names, comments and line breaks are refused. */
export function isSingleAddress(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/.test(
      value,
    )
  );
}
