import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { JournalsService } from '../journals/journals.service';
import { preprintServer } from '../journals/preprint-servers';
import type { Publication } from '../models';
import { IdentifierResolver, Resolved } from '../seams';
import { Crossref } from './crossref';
import { EuropePmc } from './europe-pmc';
import { UpstreamUnavailable } from './http-client';
import { Identifier, normaliseIds, normalisePmcid, parseIdentifier } from './identifiers';
import { jatsToText } from './jats-text';
import type { Paper } from './paper';

const FOUND_MS = 10 * 60_000;
const NOT_FOUND_MS = 60_000;
/** A Crossref answer while Europe PMC was away holds fewer ids, so it is kept for a short time. */
const PARTIAL_MS = 30_000;
const MAX_CACHED = 500;

interface Found {
  paper: Paper | null;
  partial: boolean;
}

@Injectable()
export class ResolverService extends IdentifierResolver {
  private readonly logger = new Logger(ResolverService.name);
  private readonly papers = new Map<string, { until: number; paper: Promise<Found> }>();

  constructor(
    private readonly europePmc: EuropePmc,
    private readonly crossref: Crossref,
    private readonly journals: JournalsService,
  ) {
    super();
  }

  /** Null when nothing is found. Throws 503 when a source did not answer and none found it. */
  async resolve(identifier: string): Promise<Resolved | null> {
    const id = parseIdentifier(identifier);
    if (!id) return null;
    const paper = await this.paper(id);
    return paper ? this.withJournal(paper) : null;
  }

  async fullText(pmcid: string): Promise<string | null> {
    const id = normalisePmcid(pmcid);
    if (!id) return null;
    const paper = await this.paper({ kind: 'pmcid', value: id });
    if (!paper?.fullText) return null;
    try {
      const xml = await this.europePmc.fullTextXml(id);
      return xml === null ? null : jatsToText(xml);
    } catch (err) {
      if (err instanceof UpstreamUnavailable) return null;
      throw err;
    }
  }

  normalise(publication: Partial<Publication>): Resolved['normalised'] {
    return normaliseIds(publication);
  }

  private async withJournal(paper: Paper): Promise<Resolved> {
    const { publication, ids, openAccess, licence, fullText } = paper;
    const journalId = paper.preprint
      ? preprintServer(paper.venues, ids.doi)
      : await this.journals.match({
          nlmId: paper.nlmId,
          issns: paper.issns,
          names: paper.venues,
        });
    const listed = journalId ? await this.journals.get(journalId) : null;
    // PubMed lists some preprints as articles of a "journal" that is the server.
    const preprint = paper.preprint || (listed?.id.startsWith('server:') ?? false);
    return {
      publication: { ...publication, journal: listed?.name ?? publication.journal },
      journalId: listed?.id ?? null,
      journalStatus: preprint
        ? 'preprint'
        : listed
          ? 'resolved'
          : publication.journal
            ? 'unlisted'
            : 'none',
      openAccess,
      ...(licence ? { licence } : {}),
      fullText,
      normalised: ids,
    };
  }

  private async paper(id: Identifier): Promise<Paper | null> {
    const key = `${id.kind}:${id.value}`;
    const cached = this.papers.get(key);
    if (cached && cached.until > Date.now()) return (await cached.paper).paper;
    this.papers.delete(key);
    while (this.papers.size >= MAX_CACHED) {
      const oldest = this.papers.keys().next().value;
      if (oldest === undefined) break;
      this.papers.delete(oldest);
    }
    const paper = this.lookUp(id);
    const entry = { until: Date.now() + FOUND_MS, paper };
    this.papers.set(key, entry);
    paper.then(
      (found) => {
        if (found.partial) entry.until = Date.now() + PARTIAL_MS;
        else if (!found.paper) entry.until = Date.now() + NOT_FOUND_MS;
      },
      () => {
        if (this.papers.get(key) === entry) this.papers.delete(key);
      },
    );
    return (await paper).paper;
  }

  private async lookUp(id: Identifier): Promise<Found> {
    let unavailable = false;
    const attempt = async (source: string, find: () => Promise<Paper | null>) => {
      try {
        return await find();
      } catch (err) {
        if (!(err instanceof UpstreamUnavailable)) throw err;
        this.logger.warn(`${source} did not answer.`);
        unavailable = true;
        return null;
      }
    };
    const found =
      (await attempt('Europe PMC', () => this.europePmc.find(id))) ??
      (id.kind === 'doi' ? await attempt('Crossref', () => this.crossref.find(id.value)) : null);
    if (!found && unavailable)
      throw new ServiceUnavailableException(
        'We could not look up this paper just now. Try again soon, or enter the details by hand.',
      );
    return { paper: found, partial: unavailable };
  }
}
