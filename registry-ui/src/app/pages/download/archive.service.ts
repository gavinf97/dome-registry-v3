import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';

export interface ArchiveFile {
  name: string;
  size: number;
  url?: string;
}

/** The copies of the whole Registry on Zenodo. `tools/archive` writes public/archive.json. */
export interface Archive {
  conceptDoi: string;
  conceptUrl: string;
  versionDoi: string | null;
  versionUrl: string | null;
  version: string | null;
  date: string | null;
  entries: number | null;
  files: ArchiveFile[];
  note?: string;
}

/** The concept DOI leads to the newest version, so this is right even when the file is missing. */
export const ANY_VERSION: Archive = {
  conceptDoi: '10.5281/zenodo.18301460',
  conceptUrl: 'https://doi.org/10.5281/zenodo.18301460',
  versionDoi: null,
  versionUrl: null,
  version: null,
  date: null,
  entries: null,
  files: [],
};

@Injectable({ providedIn: 'root' })
export class ArchiveService {
  /** A file of the site and not an answer of the API, so what is added to API calls is left out. */
  private readonly http = new HttpClient(inject(HttpBackend));

  latest(): Observable<Archive> {
    return this.http.get<Partial<Archive> | null>('/archive.json').pipe(
      map((found) => ({
        ...ANY_VERSION,
        ...found,
        conceptUrl: found?.conceptUrl || ANY_VERSION.conceptUrl,
        files: Array.isArray(found?.files) ? found.files : [],
      })),
      catchError(() => of(ANY_VERSION)),
    );
  }
}
