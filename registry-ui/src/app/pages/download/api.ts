import { Component } from '@angular/core';
import { CopyButton } from '../../shared/copy-button';

interface Route {
  method: string;
  path: string;
  text: string;
}

@Component({
  selector: 'app-api-help',
  imports: [CopyButton],
  templateUrl: './api.html',
  styleUrl: './api.scss',
})
export class ApiHelp {
  protected readonly origin = window.location.origin;
  protected readonly reading: Route[] = [
    { method: 'GET', path: '/api/entries', text: 'Published entries. Takes q, journal, year, yearFrom, yearTo, authorship (ai or human), minScore, sort, skip and limit (up to 100).' },
    { method: 'GET', path: '/api/entries/{id}', text: 'One entry with its answers and details, where each one came from, and its versions.' },
    { method: 'GET', path: '/api/entries/{id}/versions/{n}', text: 'One published version.' },
    { method: 'GET', path: '/api/entries/{id}/compare?from=1&to=2', text: 'Two versions, field by field.' },
    { method: 'GET', path: '/api/entries/{id}/trail', text: 'The public history, and whether its checks hold.' },
    { method: 'GET', path: '/api/entries/{id}/schema.json', text: 'The entry as a DOME schema v1.0.0 document.' },
    { method: 'GET', path: '/api/entries/{id}/jsonld', text: 'The entry as schema.org and Bioschemas JSON-LD.' },
    { method: 'GET', path: '/api/entries/{id}/details.json', text: 'The optional details of the latest version, with the version of their definition.' },
    { method: 'GET', path: '/api/details/schema', text: 'The definition of the optional details.' },
    { method: 'GET', path: '/api/stats', text: 'The figures on the Trends page.' },
    { method: 'GET', path: '/api/journals', text: 'Journals by name or ISSN. Takes q, limit and skip.' },
    { method: 'GET', path: '/api/journals/{id}/stats', text: 'The figures of one journal.' },
  ];
  protected readonly old: Route[] = [
    { method: 'GET', path: '/api/review', text: 'Published entries in the shape of Registry v1.' },
    { method: 'GET', path: '/api/review/{shortid}', text: 'One entry in the shape of Registry v1.' },
    { method: 'GET', path: '/api/review/pmid/{pmid}', text: 'Entries for a PubMed ID.' },
    { method: 'GET', path: '/api/review/total', text: 'Counts used by earlier clients.' },
    { method: 'GET', path: '/api/markup/{shortid}', text: 'Markup in the shape of Registry v1.' },
  ];
  protected readonly example = `curl "${this.origin}/api/entries?q=protein&limit=5"`;
  protected readonly jsonld = `curl -L -H "Accept: application/ld+json" "${this.origin}/review/ENTRY_ID"`;
  protected readonly token = `curl -H "Authorization: Bearer YOUR_TOKEN" "${this.origin}/api/my/entries"`;
}
