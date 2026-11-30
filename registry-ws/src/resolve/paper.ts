import type { Publication } from '../models';
import type { NormalisedIds } from './identifiers';

/** What one source says about a paper, after checking. */
export interface Paper {
  publication: Publication;
  ids: NormalisedIds;
  preprint: boolean;
  nlmId?: string;
  issns: string[];
  /** Names of the journal, or of the preprint server. */
  venues: string[];
  openAccess: boolean;
  licence?: string;
  fullText: boolean;
}

export const MAX = { title: 1000, authors: 8000, journal: 500, licence: 60 } as const;
