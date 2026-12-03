import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Entry, Revision } from '../models';
import { Assignment, JournalAssigner } from './journal-assigner';
import { withAuthorOrcids } from './text';
import { WriterTools } from './writer-tools';

export interface Assigned {
  revision: Revision;
  assignment: Assignment | null;
}

/** Keeps the journal and the AI mark of an unpublished entry in step with its working copy. */
@Injectable()
export class JournalSync {
  constructor(
    private readonly tools: WriterTools,
    private readonly journals: JournalAssigner,
  ) {}

  /**
   * Before the first publication the journal follows the identifiers. A lookup fault does not lose
   * a save: the journal is checked again when the entry is sent.
   */
  async assign(entry: Entry, revision: Revision, mustSucceed = false): Promise<Assigned> {
    if (entry.publishedRevisionId) return { revision, assignment: null };
    try {
      const known = entry.normalised ?? {};
      const assignment = await this.journals.reassign(entry, revision.publication, known);
      if (!assignment) return { revision, assignment };
      // The identifiers changed, so iDs of the authors of the old paper must not stay.
      const publication = withAuthorOrcids(
        { ...revision.publication, journal: assignment.journalName },
        assignment.authorOrcids ?? [],
      );
      return { revision: { ...revision, publication }, assignment };
    } catch (err) {
      if (mustSucceed || !(err instanceof ServiceUnavailableException)) throw err;
      return { revision, assignment: null };
    }
  }

  async applyToEntry(entry: Entry, { revision, assignment }: Assigned): Promise<Entry> {
    if (entry.publishedRevisionId) return entry;
    const isAiGenerated = this.tools.aiMark(entry, revision);
    if (!assignment && isAiGenerated === entry.isAiGenerated) return entry;
    const journal = assignment && {
      journalId: assignment.journalId,
      journalSource: assignment.journalSource,
      normalised: assignment.normalised,
    };
    const updated = await this.tools.store.casEntry(entry, { ...journal, isAiGenerated });
    // The text is saved. The journal is checked again on submit, and the AI mark on publication.
    return updated ?? entry;
  }

  /** The journal decides who reviews, so it must be known before the entry is sent. */
  async check(entry: Entry, revision: Revision): Promise<{ entry: Entry; revision: Revision }> {
    const assigned = await this.assign(entry, revision, true);
    if (!assigned.assignment) return { entry, revision: assigned.revision };
    const updated = await this.applyToEntry(entry, assigned);
    if (updated === entry) throw await this.tools.conflict(entry.shortid);
    return { entry: updated, revision: assigned.revision };
  }
}
