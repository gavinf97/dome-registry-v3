import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Entry, Publication } from '../models';
import { IdentifierResolver, JournalDirectory, Resolved } from '../seams';
import { authorOrcidsOf } from './text';

export type JournalFields = Pick<Entry, 'journalId' | 'journalSource' | 'normalised'>;

export interface Assignment extends JournalFields {
  /** The name to show as `publication.journal`. */
  journalName: string;
  /** Author ORCID iDs found for the identifiers. Missing when nothing was looked up. */
  authorOrcids?: string[];
}

const NONE = { journalId: null, journalSource: 'none', journalName: '' } as const;

const same = (a: Resolved['normalised'], b: Resolved['normalised'] | undefined): boolean =>
  (['doi', 'pmid', 'pmcid'] as const).every((k) => (a[k] ?? '') === (b?.[k] ?? ''));

/**
 * Decides which journal an entry belongs to. The answer comes from the identifier of the paper and
 * never from text a person typed, because the journal decides who may review.
 */
@Injectable()
export class JournalAssigner {
  private readonly logger = new Logger(JournalAssigner.name);

  constructor(
    private readonly resolver: IdentifierResolver,
    private readonly journals: JournalDirectory,
  ) {}

  /** Null when nothing was found. 503 when the lookup services cannot be reached. */
  async lookup(identifier: string): Promise<Resolved | null> {
    try {
      return await this.resolver.resolve(identifier);
    } catch {
      this.logger.warn('An identifier lookup failed.');
      throw new ServiceUnavailableException(
        'We could not look up this paper, please try again in a few minutes.',
      );
    }
  }

  normalise(publication: Publication): Resolved['normalised'] {
    return this.resolver.normalise(publication);
  }

  async fromResolved(found: Resolved): Promise<Assignment> {
    const journal = found.journalId ? await this.journals.get(found.journalId) : null;
    const authorOrcids = authorOrcidsOf(found.publication);
    return journal
      ? {
          journalId: journal.id,
          journalSource: 'identifier',
          normalised: found.normalised,
          journalName: journal.name,
          authorOrcids,
        }
      : {
          ...NONE,
          normalised: found.normalised,
          journalName: found.publication.journal,
          authorOrcids,
        };
  }

  async fromPublication(publication: Publication): Promise<Assignment> {
    const normalised = this.normalise(publication);
    const identifier = normalised.doi ?? normalised.pmid ?? normalised.pmcid;
    const found = identifier ? await this.lookup(identifier) : null;
    const assignment = found ? await this.fromResolved(found) : NONE;
    return { ...assignment, normalised };
  }

  /** For details a person typed. Works without the lookup services: the journal is set on submit. */
  async fromTyped(publication: Publication): Promise<Assignment> {
    try {
      return await this.fromPublication(publication);
    } catch (err) {
      if (err instanceof ServiceUnavailableException) return { ...NONE, normalised: {} };
      throw err;
    }
  }

  /**
   * The new journal when the identifiers moved away from `known`, or null when nothing changes.
   * A journal set by an admin stays.
   */
  async reassign(
    entry: Entry,
    publication: Publication,
    known: Resolved['normalised'],
  ): Promise<Assignment | null> {
    const normalised = this.normalise(publication);
    if (same(normalised, known)) return null;
    if (entry.journalSource !== 'admin') return this.fromPublication(publication);
    const { journalId, journalSource } = entry;
    return { journalId, journalSource, normalised, journalName: publication.journal };
  }

  /** The display name of the entry's journal, or the text the publication already holds. */
  async displayName(journalId: string | null, text: string): Promise<string> {
    if (!journalId) return text;
    return (await this.journals.get(journalId))?.name ?? text;
  }
}
