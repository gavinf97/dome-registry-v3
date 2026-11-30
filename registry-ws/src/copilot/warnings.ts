import type { CopilotWarning } from '../models';

/** The codes of registry-copilot/copilot/hostile.py, in words for the people who review an entry. */
export const WARNINGS: Readonly<Record<string, string>> = {
  hidden_instructions:
    'The PDF that Copilot read had hidden text that tries to direct AI tools. It was left out. Check every answer against the paper.',
  hidden_text:
    'The PDF that Copilot read had a lot of text that a reader cannot see. It was left out.',
  ai_instructions:
    'The paper that Copilot read has text that speaks to AI tools. Check every answer against the paper.',
  odd_characters: 'The paper that Copilot read had many characters that cannot be seen.',
  repeated_text: 'The paper that Copilot read repeats the same lines many times.',
  scan: 'Some pages that Copilot read are pictures with their text underneath.',
  not_drawn: 'Some pages that Copilot read could not be checked for hidden text.',
  answer_removed: 'A drafted answer was removed because it did not come from the paper.',
};
export const MAX_WARNINGS = 30;

/** Each code once, with the pages it was found on. */
export function explain(warnings: readonly CopilotWarning[]): { text: string; pages: number[] }[] {
  const found = new Map<string, Set<number>>();
  for (const { code, page, document } of warnings) {
    if (!Object.hasOwn(WARNINGS, code)) continue;
    const pages = found.get(code) ?? new Set<number>();
    // Page numbers of a supplementary file would read as pages of the paper.
    if (page && !document) pages.add(page);
    found.set(code, pages);
  }
  return [...found].map(([code, pages]) => ({
    text: WARNINGS[code]!,
    pages: [...pages].sort((a, b) => a - b),
  }));
}
