/** The ways Copilot drafts, by the id the service uses, with their names on the About Copilot page. */
export const COPILOT_MODES: ReadonlyMap<string, string> = new Map([
  ['large', 'Large model'],
  ['small', 'Small model'],
  ['short-context', 'Short context'],
  ['details', 'Paper details'],
]);

export interface PromptVersion {
  /** Also the part of /about/copilot that explains it. */
  id: string;
  label: string;
  version: string;
}

const SEMVER = '\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}(?:-[0-9A-Za-z.]{1,20})?';
const FORM = new RegExp(`^([a-z][a-z0-9-]{0,29})@(${SEMVER})$`);
/** A version such as 1.0.0, safe to put in an address. */
export const isVersion = (value: string): boolean => new RegExp(`^${SEMVER}$`).test(value);

/**
 * The mode and version in a run's `promptVersion`, such as `large@1.0.0`. Null for the forms used
 * before the modes had names, such as `ifca-e157c7b/p2.5`, and for a mode this site does not know.
 */
export function parsePromptVersion(value: string | null | undefined): PromptVersion | null {
  const match = FORM.exec(value ?? '');
  const label = match ? COPILOT_MODES.get(match[1]) : undefined;
  return match && label ? { id: match[1], label, version: match[2] } : null;
}

/** "Large model, prompts 1.0.0", or an older form as it is. */
export function promptVersionText(value: string): string {
  const parsed = parsePromptVersion(value);
  return parsed ? `${parsed.label}, prompts ${parsed.version}` : value;
}
