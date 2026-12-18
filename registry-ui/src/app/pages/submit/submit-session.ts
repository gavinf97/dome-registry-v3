import { Injectable, signal } from '@angular/core';
import { BuiltinId, CopilotEvent, Resolved } from '../../core/api/types';

/** A run that has been sent to the server, read by the page that shows its progress. */
export interface StartedRun {
  entryId: string;
  events: AsyncIterable<CopilotEvent>;
  abort: AbortController;
}

/** The model of the last run, so that "Try again" need not ask for it. Never the key. */
export interface ModelChoice {
  choice: BuiltinId | 'own';
  baseUrl: string;
  model: string;
  /** Small model mode. */
  small: boolean;
  consentVersion: string;
}

/**
 * What the Submit steps pass to each other while the page stays open. Files stay in memory and
 * are dropped when a draft is ready. A model key never comes near this.
 */
@Injectable({ providedIn: 'root' })
export class SubmitSession {
  readonly entryId = signal('');
  readonly resolved = signal<Resolved | null>(null);
  readonly pdfs = signal<readonly File[]>([]);
  readonly model = signal<ModelChoice | null>(null);
  /** True while a person chooses another paper for the model they set up. */
  readonly anotherPaper = signal(false);
  private started: StartedRun | null = null;

  start(entryId: string, resolved: Resolved | null, pdfs: readonly File[]): void {
    this.clear();
    this.entryId.set(entryId);
    this.resolved.set(resolved);
    this.pdfs.set(pdfs);
  }

  hand(run: StartedRun, model: ModelChoice): void {
    this.started = run;
    this.model.set(model);
  }

  /** The run of this entry that no page reads yet. */
  take(entryId: string): StartedRun | null {
    const run = this.started?.entryId === entryId ? this.started : null;
    if (run) this.started = null;
    return run;
  }

  /** The paper goes and the model stays. There is no key to keep. */
  changePaper(entryId: string): void {
    const model = this.model();
    this.clear();
    this.entryId.set(entryId);
    this.model.set(model);
    this.anotherPaper.set(true);
  }

  clear(): void {
    this.anotherPaper.set(false);
    this.entryId.set('');
    this.resolved.set(null);
    this.pdfs.set([]);
    this.model.set(null);
    this.started = null;
  }
}

/** Any number of files. One upload has to stop somewhere, and the server says the same. */
export const MAX_TOTAL_MB = 200;

/** Returns a sentence when the files cannot be used. The server checks the content as well. */
export function pdfProblem(files: readonly File[], maxMb: number): string {
  for (const file of files) {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) return `${file.name} is not a PDF.`;
    if (file.size === 0) return `${file.name} is empty.`;
    if (file.size > maxMb * 1024 * 1024) return `${file.name} is larger than ${maxMb} MB.`;
  }
  const total = files.reduce((n, file) => n + file.size, 0);
  if (total > MAX_TOTAL_MB * 1024 * 1024) return `The files together are larger than ${MAX_TOTAL_MB} MB.`;
  return '';
}

export function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
