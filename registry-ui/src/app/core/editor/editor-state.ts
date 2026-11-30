import { Answer, AnswerPatch, DetailPatch, Origin, WorkingCopy, WorkingPatch } from '../api/types';
import { asText, detailId, detailOf, detailTypes, isDetail, parseDetail, slotById, splitId, ParsedDetail } from '../dome/details';
import { contentValue, DOME_FIELDS, normalisePath } from '../dome/fields';
import { isDrafted } from '../dome/labels';

/** A field both people changed since the last shared copy. */
export interface Conflict {
  path: string;
  mine: string;
  theirs: string;
}

export interface LocalEdit {
  /** As typed. Details with a list have one item on each line. */
  value: string;
  /** Set when the person has said the drafted answer is right. */
  accepted?: boolean;
  /** The server has this value, in a form of its own. Kept so that the text does not jump while typing. */
  stored?: boolean;
}

export type PublicationKey = 'title' | 'authors' | 'year' | 'doi' | 'pmid' | 'pmcid';

/** The saved value of an answer, an optional detail or a field of the paper, as text. */
export function savedValue(copy: WorkingCopy, path: string): string {
  if (isDetail(path)) return asText(detailOf(copy.details, path));
  const [group, key] = normalisePath(path).split('/');
  if (group === 'publication') return String(copy.publication[key as PublicationKey] ?? '');
  return contentValue(copy.content, path);
}

/** The server trims text and uses one kind of line break. */
export function sameText(a: string, b: string): boolean {
  return tidy(a) === tidy(b);
}

const tidy = (text: string): string => text.replace(/\r\n?/g, '\n').trim();

/** The server refuses a whole save when the year is half typed, so it waits until it is complete. */
export function yearIncomplete(edits: ReadonlyMap<string, LocalEdit>): boolean {
  const edit = edits.get('publication/year');
  return edit !== undefined && !/^(\d{4})?$/.test(edit.value.trim());
}

/** Reads a typed detail. Null when its definition is not known. */
export function readDetail(id: string, raw: string): ParsedDetail | null {
  const slot = slotById(id);
  const types = detailTypes();
  return slot && types ? parseDetail(slot.type, raw, types) : null;
}

/** Details that cannot be saved as they are typed. They are held back and explained. */
export function unreadable(edits: ReadonlyMap<string, LocalEdit>): string[] {
  return [...edits].filter(([id, edit]) => isDetail(id) && readDetail(id, edit.value)?.problems.length).map(([id]) => id);
}

function detailPatch(copy: WorkingCopy, id: string, edit: LocalEdit): DetailPatch | null {
  const read = readDetail(id, edit.value);
  if (!read || read.problems.length || edit.stored) return null;
  const changed = asText(read.value) !== savedValue(copy, id);
  if (!changed && edit.accepted === undefined) return null;
  return { ...splitId(id), value: read.value, ...originOf(copy.provenance[id], edit, read.value !== null) };
}

/** A drafted value stays drafted when it is edited. Anything else is the person's own. */
function originOf(before: Answer | undefined, edit: LocalEdit, filled: boolean): Origin {
  if (before && isDrafted(before) && filled) {
    return { source: before.source as 'copilot' | 'agent_skill', accepted: edit.accepted ?? before.accepted };
  }
  return { source: 'manual', accepted: true };
}

/** Only what this person changed. Unchanged fields are never sent. */
export function buildPatch(
  copy: WorkingCopy,
  edits: ReadonlyMap<string, LocalEdit>,
  changeNote?: string,
): WorkingPatch | null {
  const answers: AnswerPatch[] = [];
  const details: DetailPatch[] = [];
  const publication: Record<string, string> = {};
  for (const [path, edit] of edits) {
    if (isDetail(path)) {
      const detail = detailPatch(copy, path, edit);
      if (detail) details.push(detail);
      continue;
    }
    const [group, key] = path.split('/');
    if (group === 'publication') {
      if (key === 'year' && yearIncomplete(edits)) continue;
      if (!sameText(edit.value, savedValue(copy, path))) publication[key] = edit.value;
      continue;
    }
    const changed = !sameText(edit.value, savedValue(copy, path));
    const accepting = edit.accepted !== undefined;
    if (!changed && !accepting) continue;
    answers.push({ path, value: edit.value, ...originOf(copy.provenance[path], edit, edit.value.trim() !== '') });
  }
  const noteChanged = changeNote !== undefined && !sameText(changeNote, copy.changeNote);
  if (!answers.length && !details.length && !Object.keys(publication).length && !noteChanged) return null;
  return {
    rev: copy.rev,
    ...(Object.keys(publication).length ? { publication } : {}),
    ...(answers.length ? { answers } : {}),
    ...(details.length ? { details } : {}),
    ...(noteChanged ? { changeNote } : {}),
  };
}

/**
 * Removes edits the server now holds. Text typed during the save stays. The server trims text, so
 * an edit that differs only by a space at the end stays on screen but is not sent again.
 */
export function settle(
  sent: WorkingPatch,
  saved: WorkingCopy,
  edits: ReadonlyMap<string, LocalEdit>,
  /** The edits as they were when the save began. */
  before: ReadonlyMap<string, LocalEdit> = edits,
): Map<string, LocalEdit> {
  const left = new Map(edits);
  const done = (path: string, value: string): void => {
    const edit = left.get(path);
    if (!edit || edit.value !== value) return;
    if (savedValue(saved, path) === value || !sameText(savedValue(saved, path), value)) left.delete(path);
    else left.set(path, { value });
  };
  for (const answer of sent.answers ?? []) done(answer.path, answer.value);
  for (const { path, key } of sent.details ?? []) {
    const id = detailId(path, key);
    const edit = left.get(id);
    if (!edit || edit.value !== before.get(id)?.value) continue;
    if (edit.value === savedValue(saved, id)) left.delete(id);
    else left.set(id, { value: edit.value, stored: true });
  }
  for (const [key, value] of Object.entries(sent.publication ?? {})) done(`publication/${key}`, String(value));
  return left;
}

/** Fields where the saved text moved underneath an unsaved edit. */
export function findConflicts(
  base: WorkingCopy,
  latest: WorkingCopy,
  edits: ReadonlyMap<string, LocalEdit>,
): Conflict[] {
  const conflicts: Conflict[] = [];
  for (const [path, edit] of edits) {
    if (edit.stored) continue;
    const theirs = savedValue(latest, path);
    if (theirs !== savedValue(base, path) && !sameText(theirs, edit.value)) {
      conflicts.push({ path, mine: edit.value, theirs });
    }
  }
  return conflicts;
}

export interface FieldStatus {
  drafted: boolean;
  accepted: boolean;
  empty: boolean;
}

export function fieldStatus(
  answer: Answer | undefined,
  value: string,
  edit: LocalEdit | undefined,
): FieldStatus {
  const drafted = isDrafted(answer) && value.trim() !== '';
  return {
    drafted,
    accepted: !drafted || (edit?.accepted ?? answer?.accepted ?? false),
    empty: value.trim() === '',
  };
}

/** Drafted answers and details a person has not accepted yet. Sending for review waits for these. */
export function unaccepted(copy: WorkingCopy, edits: ReadonlyMap<string, LocalEdit>): string[] {
  const details = Object.keys(copy.provenance).filter(isDetail);
  const ids = DOME_FIELDS.flatMap(({ path }) => [path, ...details.filter((id) => splitId(id).path === path)]);
  return ids.filter((id) => {
    const edit = edits.get(id);
    const status = fieldStatus(copy.provenance[id], edit?.value ?? savedValue(copy, id), edit);
    return status.drafted && !status.accepted;
  });
}
