/** Lower-case letters and digits only. tools/journals/common.py must agree. */
export function journalKey(name: string): string {
  return stripMarks(name)
    .toLowerCase()
    .replaceAll('&', 'and')
    .replace(/[^a-z0-9]/g, '');
}

/** Lower-case words with single spaces, for searching. */
export function searchText(name: string): string {
  return stripMarks(name)
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const stripMarks = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '');

/** The ISSN as 1234-567X, or null when the form or the check digit is wrong. */
export function normaliseIssn(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^\s*(\d{4})-?(\d{3}[\dX])\s*$/i.exec(value.slice(0, 40));
  if (!match) return null;
  const digits = `${match[1]}${match[2]}`.toUpperCase();
  let total = 0;
  for (let i = 0; i < 8; i++) total += (8 - i) * (digits[i] === 'X' ? 10 : Number(digits[i]));
  return total % 11 === 0 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : null;
}

/** The form of a journal id in an address. */
export const JOURNAL_ID = /^[A-Za-z0-9:-]{1,80}$/;
