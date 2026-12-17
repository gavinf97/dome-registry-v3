import { Injectable } from '@nestjs/common';
import { HttpClient, UpstreamUnavailable } from './http-client';
import { normaliseDoi, NormalisedIds, normalisePmcid, normalisePmid } from './identifiers';
import { array, Json, line, object, parseObject } from './json';

const TIMEOUT_MS = 8_000;
const MAX_BYTES = 2_000_000;
const FOUND_MS = 24 * 60 * 60_000;
const NOT_FOUND_MS = 60 * 60_000;
const MAX_CACHED = 5_000;
const MAX_TERMS = 12;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What DOME Observatory says about a paper. */
export interface ObservatoryPaper {
  url: string;
  classification: 'positive' | 'negative' | 'undetermined';
  domain?: string;
  fields: string[];
  topics: string[];
  learning: string[];
  modelFamilies: string[];
  modelTypes: string[];
  modelUse: string[];
}

/** Looks a paper up in DOME Observatory by its identifiers and remembers the answer. */
@Injectable()
export class Observatory {
  private readonly papers = new Map<
    string,
    { until: number; paper: Promise<ObservatoryPaper | null> }
  >();

  constructor(private readonly http: HttpClient) {}

  /** Null when the Observatory does not have the paper. Throws when it did not answer. */
  async find(ids: NormalisedIds, now = Date.now()): Promise<ObservatoryPaper | null> {
    const query = ids.doi ?? ids.pmid ?? ids.pmcid;
    if (!query) return null;
    const known = this.papers.get(query);
    if (known && known.until > now) return known.paper;
    if (this.papers.size >= MAX_CACHED) this.papers.clear();
    const entry = { until: now + FOUND_MS, paper: this.ask(query, ids) };
    this.papers.set(query, entry);
    try {
      const paper = await entry.paper;
      if (!paper) entry.until = now + NOT_FOUND_MS;
      return paper;
    } catch (err) {
      this.papers.delete(query);
      throw err;
    }
  }

  private async ask(query: string, ids: NormalisedIds): Promise<ObservatoryPaper | null> {
    const body = await this.http.get('observatory', {
      segments: [],
      // An empty class asks for every classification. Without it only AI methods papers come back.
      query: { q: query, class: '', pageSize: '1' },
      accept: 'application/json',
      maxBytes: MAX_BYTES,
      timeoutMs: TIMEOUT_MS,
    });
    const answer = parseObject(body);
    if (!answer || !Array.isArray(answer.items)) throw new UpstreamUnavailable();
    const record = object(answer.items[0]);
    return record && samePaper(record, ids) ? toObservatoryPaper(record) : null;
  }
}

/** An identifier the Observatory does not know becomes a text search, which finds other papers. */
function samePaper(record: Json, ids: NormalisedIds): boolean {
  const theirs = object(record.identifiers);
  if (!theirs) return false;
  if (ids.doi) return normaliseDoi(theirs.doi) === ids.doi;
  if (ids.pmid) return normalisePmid(theirs.pmid) === ids.pmid;
  return !!ids.pmcid && normalisePmcid(theirs.pmcid) === ids.pmcid;
}

export function toObservatoryPaper(record: Json): ObservatoryPaper | null {
  const id = line(record._id, 40);
  if (!UUID.test(id)) return null;
  const about = object(record.content_filters) ?? {};
  const terms = (value: unknown): string[] => [
    ...new Set(
      array(value, MAX_TERMS)
        .map((v) => line(v, 120))
        .filter(Boolean),
    ),
  ];
  const decision = object(record.llm_classification)?.classification;
  const domain = line(about.domain_tier1, 120);
  return {
    url: `https://observatory.dome-ml.org/record/${id}`,
    classification: decision === 'positive' || decision === 'negative' ? decision : 'undetermined',
    ...(domain ? { domain } : {}),
    fields: terms(about.domain_tier2),
    topics: terms(about.domain_tier3),
    learning: terms(about.learning_paradigm),
    modelFamilies: terms(about.model_family),
    modelTypes: terms(about.model_type),
    modelUse: terms(about.model_use),
  };
}
