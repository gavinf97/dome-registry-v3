import { Injectable, signal } from '@angular/core';
import { KeptRun, WorkingCopy } from '../api/types';
import { asText } from '../dome/details';
import { isDrafted } from '../dome/labels';
import { draftId, keptDrafts } from './draft-answers';
import { sameText, savedValue } from './editor-state';

const KEY = 'registry-copilot-seen';
const MAX_RUNS = 20;

type Seen = Record<string, string[]>;

/**
 * Remembers which drafted answers have already been in the entry, so an answer that the person
 * cleared is not offered again. The API does not say what was cleared, so this is kept in the
 * browser: run ids and the names of answers and details, and no text.
 */
@Injectable({ providedIn: 'root' })
export class RunMemory {
  private readonly seen = signal<Seen>(read());
  /** Runs the person put off with "Not now". Asked again on the next visit. */
  private readonly putOff = signal<ReadonlySet<string>>(new Set());

  handled(runId: string): ReadonlySet<string> {
    return new Set(this.seen()[runId] ?? []);
  }

  remember(runId: string, paths: readonly string[]): void {
    const known = this.seen()[runId] ?? [];
    const fresh = paths.filter((path) => !known.includes(path));
    if (!runId || !fresh.length) return;
    const next: Seen = { ...this.seen() };
    delete next[runId];
    next[runId] = [...known, ...fresh];
    this.seen.set(Object.fromEntries(Object.entries(next).slice(-MAX_RUNS)));
    try {
      localStorage.setItem(KEY, JSON.stringify(this.seen()));
    } catch {
      // Without storage a cleared answer may be offered once more. Nothing is added without asking.
    }
  }

  /** Notes the answers of this run that the entry holds now. */
  note(run: KeptRun, copy: WorkingCopy): void {
    this.remember(
      run.runId,
      keptDrafts(run)
        .filter((draft) => {
          const id = draftId(draft);
          const provenance = copy.provenance[id];
          return isDrafted(provenance) && (provenance.edited || sameText(savedValue(copy, id), asText(draft.value)));
        })
        .map(draftId),
    );
  }

  later(runId: string): void {
    this.putOff.set(new Set(this.putOff()).add(runId));
  }

  isPutOff(runId: string): boolean {
    return this.putOff().has(runId);
  }
}

function read(): Seen {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, string[]] => Array.isArray(entry[1])),
    );
  } catch {
    return {};
  }
}
