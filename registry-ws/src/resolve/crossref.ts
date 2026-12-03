import { Injectable } from '@nestjs/common';
import { HttpClient, UpstreamUnavailable } from './http-client';
import { normaliseDoi, normaliseOrcids } from './identifiers';
import { array, Json, line, object, parseObject, title } from './json';
import { MAX, Paper } from './paper';

const TIMEOUT_MS = 8_000;
const MAX_BYTES = 4_000_000;
const MAX_AUTHORS = 500;

@Injectable()
export class Crossref {
  constructor(private readonly http: HttpClient) {}

  async find(doi: string): Promise<Paper | null> {
    const body = await this.http.get('crossref', {
      segments: [doi],
      accept: 'application/json',
      maxBytes: MAX_BYTES,
      timeoutMs: TIMEOUT_MS,
    });
    if (body === null) return null;
    const message = object(parseObject(body)?.message);
    if (!message) throw new UpstreamUnavailable();
    return normaliseDoi(message.DOI) === doi ? toPaper(message, doi) : null;
  }
}

export function toPaper(m: Json, doi: string): Paper | null {
  const name = title(array(m.title, 1)[0], MAX.title);
  if (!name) return null;
  const preprint = m.type === 'posted-content';
  const containers = [...array(m['container-title'], 5), ...array(m['short-container-title'], 5)];
  const servers = array(m.institution, 5).map((i) => object(i)?.name);
  const venues = (preprint ? [...servers, ...containers, m['group-title']] : containers)
    .map((v) => title(v, MAX.journal))
    .filter(Boolean);
  const licence = creativeCommons(array(m.license, 20));
  const people = array(m.author, MAX_AUTHORS);
  const authorOrcids = normaliseOrcids(people.map((a) => object(a)?.ORCID));
  return {
    publication: {
      title: name,
      authors: authors(people),
      journal: venues[0] ?? '',
      year: year(m),
      doi,
      pmid: '',
      pmcid: '',
      tags: [],
      ...(authorOrcids.length ? { authorOrcids } : {}),
    },
    ids: { doi },
    preprint,
    issns: preprint
      ? []
      : array(m.ISSN, 10)
          .map((v) => line(v, 20))
          .filter(Boolean),
    venues: [...new Set(venues)],
    openAccess: licence !== undefined,
    ...(licence ? { licence } : {}),
    fullText: false,
  };
}

/** The form Europe PMC uses: family name, then initials. */
function authors(list: unknown[]): string {
  const names = list.map((entry) => {
    const a = object(entry);
    const family = line(a?.family, 200);
    if (!family) return line(a?.name, 300);
    const initials = line(a?.given, 200)
      .split(/[\s.-]+/)
      .map((part) => part.charAt(0).toUpperCase())
      .join('');
    return initials ? `${family} ${initials}` : family;
  });
  return line(names.filter(Boolean).join(', '), MAX.authors);
}

function year(m: Json): string {
  for (const key of ['published', 'issued', 'posted', 'created']) {
    const parts = array(object(m[key])?.['date-parts'], 1)[0];
    const value = array(parts, 1)[0];
    if (typeof value === 'number' && value >= 1500 && value < 2100) return String(value);
  }
  return '';
}

function creativeCommons(licences: unknown[]): string | undefined {
  for (const entry of licences) {
    const l = object(entry);
    if (l?.['content-version'] === 'tdm') continue;
    const match =
      /^https?:\/\/creativecommons\.org\/(?:licenses\/(by(?:-nc)?(?:-nd|-sa)?)|publicdomain\/(zero))\//i.exec(
        line(l?.URL, 200),
      );
    if (match) return match[2] ? 'cc0' : `cc ${match[1]!.toLowerCase()}`;
  }
  return undefined;
}
