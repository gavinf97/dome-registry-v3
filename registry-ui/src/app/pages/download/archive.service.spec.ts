import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ANY_VERSION, Archive, ArchiveService } from './archive.service';

describe('ArchiveService', () => {
  let server: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    server = TestBed.inject(HttpTestingController);
  });

  const ask = () => {
    let got: Archive | undefined;
    TestBed.inject(ArchiveService).latest().subscribe((a) => (got = a));
    return { request: server.expectOne('/archive.json'), got: () => got };
  };

  it('gives what the file says', () => {
    const { request, got } = ask();
    request.flush({ ...ANY_VERSION, version: '2.0.0', entries: 1148, files: [{ name: 'a.json', size: 1 }] });
    expect(got()).toMatchObject({ version: '2.0.0', entries: 1148, files: [{ name: 'a.json', size: 1 }] });
  });

  it('falls back to the link to all versions', () => {
    const missing = ask();
    missing.request.flush('', { status: 404, statusText: 'Not Found' });
    expect(missing.got()).toEqual(ANY_VERSION);
    const empty = ask();
    empty.request.flush({ conceptUrl: null, files: null });
    expect(empty.got()).toEqual(ANY_VERSION);
  });
});
