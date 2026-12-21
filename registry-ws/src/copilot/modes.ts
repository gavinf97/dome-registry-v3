/** The ways Copilot drafts the 21 answers, by the id the service knows them by. */
export const MODES = ['large', 'small', 'short-context'] as const;
export type Mode = (typeof MODES)[number];

/** The numbers the modes had before they had names. A service older than the names reads only these. */
const NUMBER: Readonly<Record<Mode, string>> = { small: '1', large: '2', 'short-context': '3' };
const BY_NUMBER: Readonly<Record<string, Mode>> = { '1': 'small', '2': 'large' };

/** One way of drafting, as the service's health lists it. */
export interface CopilotMode {
  id: string;
  label: string;
  /** The semantic version of its words, such as 1.0.0. */
  version: string;
}

const ID = /^[a-z][a-z0-9-]{0,29}$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.]{1,20})?$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const MAX_LABEL = 60;
const MAX_MODES = 10;

/** Only well formed modes, each id once. An older service sends none, so the list is empty. */
export function readModes(items: unknown): CopilotMode[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: CopilotMode[] = [];
  for (const item of items.slice(0, MAX_MODES)) {
    const { id, label, version } = (item ?? {}) as Partial<Record<keyof CopilotMode, unknown>>;
    if (typeof id !== 'string' || !ID.test(id) || seen.has(id)) continue;
    if (typeof version !== 'string' || !VERSION.test(version)) continue;
    if (typeof label !== 'string' || CONTROL.test(label)) continue;
    const name = label.trim().slice(0, MAX_LABEL).trim();
    if (!name) continue;
    seen.add(id);
    out.push({ id, label: name, version });
  }
  return out;
}

/**
 * The mode a run asks for, from `mode` or the old `pipeline`. Undefined when neither is given, and
 * null when the two disagree.
 */
export function chosenMode(mode?: string, pipeline?: string): Mode | null | undefined {
  const named = MODES.find((m) => m === mode);
  const numbered = pipeline === undefined ? undefined : BY_NUMBER[pipeline];
  if (named && numbered && named !== numbered) return null;
  return named ?? numbered;
}

/**
 * What the service is sent for a mode: its id to a service that lists modes, and the old number to
 * one that lists none. Null when the service cannot draft that way.
 */
export function modeRequest(
  mode: Mode,
  listed: readonly CopilotMode[],
): { mode: Mode } | { pipeline: string } | null {
  if (listed.length) return listed.some((m) => m.id === mode) ? { mode } : null;
  // An older service had no short context mode for a person's own model.
  return mode === 'short-context' ? null : { pipeline: NUMBER[mode] };
}
