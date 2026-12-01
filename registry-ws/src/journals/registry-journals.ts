/** Journals that ask for DOME Registry entries when they publish, by NLM id: GigaScience, GigaByte. */
export const REGISTRY_JOURNALS: readonly string[] = ['101596872', '101775049'];

export const usesRegistry = (journalId: string): boolean => REGISTRY_JOURNALS.includes(journalId);
