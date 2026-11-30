import { Answer, AnswerPatch, WorkingCopy, WorkingPatch } from '../api/types';
import { contentValue, DOME_FIELDS, normalisePath } from '../dome/fields';
import { isDrafted } from '../dome/labels';

/** A field both people changed since the last shared copy. */
export interface Conflict {
  path: string;
  mine: string;
  theirs: string;
}

export interface LocalEdit {
  value: string;
  /** Set when the person has said the drafted answer is right. */
  accepted?: boolean;
}

const PUBLICATION_KEYS = ['title', 'authors', 'year', 'doi', 'pmid', 'pmcid'] as const;
export type PublicationKey = (typeof PUBLICATION_KEYS)[number];

/** The saved value of a field, for both answers and publication details. */
export function savedValue(copy: WorkingCopy, path: string): string {
  const [group, key] = normalisePath(path).split('/');
  if (group === 'publication') return String(copy.publication[key as PublicationKey] ?? '');
  return contentValue(copy.content, path);
}

/** Only what this person changed. Unchanged fields are never sent. */
export function buildPatch(
  copy: WorkingCopy,
  edits: ReadonlyMap<string, LocalEdit>,
  changeNote?: string,
): WorkingPatch | null {
  const answers: AnswerPatch[] = [];
  const publication: Record<string, string> = {};
  for (const [path, edit] of edits) {
    const [group, key] = path.split('/');
    if (group === 'publication') {
      if (edit.value !== savedValue(copy, path)) publication[key] = edit.value;
      continue;
    }
    const changed = edit.value !== savedValue(copy, path);
    const accepting = edit.accepted !== undefined;
    if (!changed && !accepting) continue;
    const before = copy.provenance[path];
    const answer: AnswerPatch = { path, value: edit.value };
    if (isDrafted(before) && edit.value.trim()) {
      answer.source = before.source as 'copilot' | 'agent_skill';
      answer.accepted = edit.accepted ?? before.accepted;
    } else {
      answer.source = 'manual';
      answer.accepted = true;
    }
    answers.push(answer);
  }
  const noteChanged = changeNote !== undefined && changeNote !== copy.changeNote;
  if (!answers.length && !Object.keys(publication).length && !noteChanged) return null;
  return {
    rev: copy.rev,
    ...(Object.keys(publication).length ? { publication } : {}),
    ...(answers.length ? { answers } : {}),
    ...(noteChanged ? { changeNote } : {}),
  };
}

/** Removes edits the server now holds. Text typed during the save stays. */
export function settle(
  sent: WorkingPatch,
  edits: ReadonlyMap<string, LocalEdit>,
): Map<string, LocalEdit> {
  const left = new Map(edits);
  for (const answer of sent.answers ?? []) {
    const edit = left.get(answer.path);
    if (edit && edit.value === answer.value) left.delete(answer.path);
  }
  for (const [key, value] of Object.entries(sent.publication ?? {})) {
    const path = `publication/${key}`;
    if (left.get(path)?.value === value) left.delete(path);
  }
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
    const theirs = savedValue(latest, path);
    if (theirs !== savedValue(base, path) && theirs !== edit.value) {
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

/** Drafted answers a person has not accepted yet. Sending for review waits for these. */
export function unaccepted(copy: WorkingCopy, edits: ReadonlyMap<string, LocalEdit>): string[] {
  return DOME_FIELDS.filter((field) => {
    const edit = edits.get(field.path);
    const value = edit?.value ?? savedValue(copy, field.path);
    const status = fieldStatus(copy.provenance[field.path], value, edit);
    return status.drafted && !status.accepted;
  }).map((field) => field.path);
}
