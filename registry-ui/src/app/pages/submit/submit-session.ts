import { Injectable, signal } from '@angular/core';
import { Resolved } from '../../core/api/types';

/**
 * What the Submit steps pass to each other while the page stays open. Files stay in memory and
 * are dropped after a run. A model key never comes near this.
 */
@Injectable({ providedIn: 'root' })
export class SubmitSession {
  readonly entryId = signal('');
  readonly resolved = signal<Resolved | null>(null);
  readonly pdfs = signal<readonly File[]>([]);

  start(entryId: string, resolved: Resolved | null, pdfs: readonly File[]): void {
    this.entryId.set(entryId);
    this.resolved.set(resolved);
    this.pdfs.set(pdfs);
  }

  clear(): void {
    this.entryId.set('');
    this.resolved.set(null);
    this.pdfs.set([]);
  }
}

export const MAX_PDFS = 4;

/** Returns a sentence when the files cannot be used. The server checks the content as well. */
export function pdfProblem(files: readonly File[], maxMb: number): string {
  if (files.length > MAX_PDFS) return `Choose at most ${MAX_PDFS} files: the paper and up to 3 supplements.`;
  for (const file of files) {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) return `${file.name} is not a PDF.`;
    if (file.size === 0) return `${file.name} is empty.`;
    if (file.size > maxMb * 1024 * 1024) return `${file.name} is larger than ${maxMb} MB.`;
  }
  return '';
}

export function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
