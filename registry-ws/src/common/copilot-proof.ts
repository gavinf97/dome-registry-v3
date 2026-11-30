import { sign, verify } from './signing';

/** One drafted answer as Copilot sent it. */
export interface DraftedAnswer {
  runId: string;
  path: string;
  value: string;
  quote: string | null;
  page: number | null;
}

const PURPOSE = 'copilot-answer';
const signed = (a: DraftedAnswer, quoteVerified: boolean) => ({
  runId: a.runId,
  path: a.path,
  value: a.value,
  quote: a.quote ?? null,
  page: a.page ?? null,
  quoteVerified,
});

/** Goes to the browser with the answer and comes back with it, so the evidence can be trusted. */
export const proveAnswer = (key: string, a: DraftedAnswer, quoteVerified: boolean): string =>
  `${quoteVerified ? 'v' : 'u'}.${sign(key, PURPOSE, signed(a, quoteVerified))}`;

/** Null when the answer, quote or page is not exactly what Copilot sent in that run. */
export function checkAnswer(
  key: string,
  a: DraftedAnswer,
  proof: string | undefined,
): { quoteVerified: boolean } | null {
  const match = /^([vu])\.([0-9a-f]{64})$/.exec(proof ?? '');
  if (!match) return null;
  const quoteVerified = match[1] === 'v';
  return verify(key, PURPOSE, signed(a, quoteVerified), match[2]) ? { quoteVerified } : null;
}

/** One drafted detail as Copilot sent it. `key` is the name of the detail within its path. */
export interface DraftedDetail {
  runId: string;
  path: string;
  key: string;
  value: string | number | string[];
  quote: string | null;
  page: number | null;
}

const DETAIL_PURPOSE = 'copilot-detail';
const signedDetail = (d: DraftedDetail, quoteVerified: boolean) => ({
  runId: d.runId,
  path: d.path,
  key: d.key,
  value: d.value,
  quote: d.quote ?? null,
  page: d.page ?? null,
  quoteVerified,
});

/** The proof of a detail. The value is signed as canonical JSON, so 1 and "1" differ. */
export const proveDetail = (key: string, d: DraftedDetail, quoteVerified: boolean): string =>
  `${quoteVerified ? 'v' : 'u'}.${sign(key, DETAIL_PURPOSE, signedDetail(d, quoteVerified))}`;

/** Null when the value, quote or page is not exactly what Copilot sent in that run. */
export function checkDetail(
  key: string,
  d: DraftedDetail,
  proof: string | undefined,
): { quoteVerified: boolean } | null {
  const match = /^([vu])\.([0-9a-f]{64})$/.exec(proof ?? '');
  if (!match) return null;
  const quoteVerified = match[1] === 'v';
  return verify(key, DETAIL_PURPOSE, signedDetail(d, quoteVerified), match[2])
    ? { quoteVerified }
    : null;
}
