/** The longest value accepted for each kind of text. Used by the DTOs and the submission rules. */
export const LIMITS = {
  title: 1000,
  authors: 20_000,
  journal: 500,
  doi: 300,
  pmid: 30,
  tags: 50,
  tag: 100,
  answer: 20_000,
  quote: 2000,
  changeNote: 2000,
  reason: 2000,
  message: 5000,
  identifier: 500,
  /** All details of one revision, as JSON. */
  detailsBytes: 100_000,
} as const;
