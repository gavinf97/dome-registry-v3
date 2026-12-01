import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ANY_VERSION, ArchiveService } from './archive.service';

@Component({
  selector: 'app-download',
  imports: [DecimalPipe, RouterLink],
  templateUrl: './download.html',
  styleUrl: './download.scss',
})
export class Download {
  protected readonly archive = toSignal(inject(ArchiveService).latest(), { initialValue: ANY_VERSION });

  protected day(date: string): string {
    const at = new Date(date);
    if (Number.isNaN(at.getTime())) return date;
    return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  protected size(bytes: number): string {
    if (!Number.isFinite(bytes)) return '';
    if (bytes < 1000) return `${bytes} B`;
    return bytes < 1_000_000 ? `${Math.round(bytes / 1000)} kB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
  }
}
