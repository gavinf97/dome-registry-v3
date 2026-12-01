import { EntryDetail } from '../api/types';
import { DOME_FIELDS, contentValue } from './fields';
import { isDrafted, modelName } from './labels';

/** How the answers that have text were written. Each answer is counted once. */
export interface Disclosure {
  /** Drafted by AI, then accepted by a person without a change. */
  accepted: number;
  /** Drafted by AI, then changed by a person. */
  edited: number;
  /** Drafted by AI, and no person has accepted it. */
  unchecked: number;
  /** Written by a person. */
  human: number;
  /** Imported from v1, which kept no record for each answer. */
  imported: number;
  drafted: number;
  /** Optional details that began as an AI draft. */
  details: number;
  /** Such as "DOME Copilot (deepseek-flash)". */
  tools: string[];
}

export function disclosureOf(entry: Pick<EntryDetail, 'content' | 'provenance'>): Disclosure {
  const d: Disclosure = { accepted: 0, edited: 0, unchecked: 0, human: 0, imported: 0, drafted: 0, details: 0, tools: [] };
  const tools = new Set<string>();
  for (const { path } of DOME_FIELDS) {
    if (!contentValue(entry.content, path).trim()) continue;
    const answer = entry.provenance[path];
    if (isDrafted(answer)) {
      d.drafted++;
      if (!answer?.accepted) d.unchecked++;
      else if (answer.edited) d.edited++;
      else d.accepted++;
    } else if (!answer || answer.source === 'v1_import') d.imported++;
    else d.human++;
  }
  for (const [key, answer] of Object.entries(entry.provenance)) {
    if (!isDrafted(answer)) continue;
    if (key.includes('#')) d.details++;
    if (answer.source === 'agent_skill') tools.add('the DOME agent skill');
    else tools.add(answer.model ? `DOME Copilot (${modelName(answer)})` : 'DOME Copilot');
  }
  // A draft without a model adds nothing once a model is named.
  if ([...tools].some((t) => t.startsWith('DOME Copilot ('))) tools.delete('DOME Copilot');
  d.tools = [...tools];
  return d;
}
