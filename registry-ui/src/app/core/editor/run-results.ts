import { Injectable } from '@angular/core';
import { FillOutcome } from './fill-publication';

/** What a run has to tell the person, beside the answers. */
export interface RunResult extends FillOutcome {
  /** The reason, when the paper may not describe a machine learning method. */
  notMachineLearning: string;
  /** Faults that did not end the run. */
  problems: string[];
  /** Answers of the person that were left as they were. */
  kept: number;
  noun: 'answer' | 'detail';
}

/**
 * Carries the notes of a run from the page that shows the draft arriving to the page where it is
 * checked. They are read once and held in memory only.
 */
@Injectable({ providedIn: 'root' })
export class RunResults {
  private readonly held = new Map<string, RunResult>();

  put(entryId: string, result: RunResult): void {
    // A second try fills nothing again, so what the first one filled is still told.
    const before = this.held.get(entryId);
    const filled = [...new Set([...(before?.filled ?? []), ...result.filled])];
    this.held.set(entryId, { ...result, filled });
  }

  take(entryId: string): RunResult | null {
    const result = this.held.get(entryId) ?? null;
    this.held.delete(entryId);
    return result;
  }
}

/** True when there is something to show. */
export function hasNotes(result: RunResult): boolean {
  return !!(result.filled.length || result.unsure || result.notMachineLearning || result.problems.length || result.kept);
}
