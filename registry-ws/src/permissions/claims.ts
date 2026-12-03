/**
 * Who may take an entry at once, without an admin. Decision 0009. Every other claim is a request
 * that an admin decides with `claim.review`.
 */
export interface ClaimFacts {
  ownerId: string | null;
  locked: boolean;
  purged: boolean;
  /** The owner's iD as the first Registry recorded it. */
  v1OwnerOrcid?: string;
  /** The author iDs of the paper, from Europe PMC or Crossref. */
  authorOrcids: readonly string[];
}

/** What a person can do with another entry for the same paper. */
export type DuplicateRelation = 'own' | 'claimable' | 'other';

/** `verifiedOrcid` must come from a direct ORCID login with a valid signature, or be null. */
export function mayClaimAtOnce(verifiedOrcid: string | null, facts: ClaimFacts): boolean {
  if (!verifiedOrcid || facts.ownerId !== null || facts.locked || facts.purged) return false;
  return facts.v1OwnerOrcid === verifiedOrcid || facts.authorOrcids.includes(verifiedOrcid);
}

export function relationTo(
  accountId: string,
  verifiedOrcid: string | null,
  facts: ClaimFacts,
): DuplicateRelation {
  if (facts.ownerId !== null && facts.ownerId === accountId) return 'own';
  return mayClaimAtOnce(verifiedOrcid, facts) ? 'claimable' : 'other';
}
