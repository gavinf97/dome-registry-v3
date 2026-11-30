/**
 * Simple forms of the three identifiers, used to find two entries for one paper. The journals code
 * in registry-ws has the full rules. The test compares the two when that code is present.
 */
export function normaliseDoi(text: string): string | undefined {
  let value = text.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    // A stray percent sign. Use the text as it is.
  }
  let doi = /(?:^|[/:=\s])(10\.\d{4,9}\/[^\s"<>?#]+)/.exec(value)?.[1]?.toLowerCase();
  if (!doi) return undefined;
  doi = doi.replace(/[.,;:\]}]+$/, '');
  // A last bracket stays when it has a partner, because some older DOIs end in one.
  while (doi.endsWith(')') && doi.split('(').length < doi.split(')').length)
    doi = doi.slice(0, -1).replace(/[.,;:]+$/, '');
  return doi.replace(/\/(?:full|abstract|pdf|epdf|html|meta)$/, '');
}

export function normalisePmid(text: string): string | undefined {
  const match =
    /^(?:pmid:?\s*|https?:\/\/(?:www\.)?(?:pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov\/pubmed)\/)?0*([1-9]\d{0,8})\/?$/i.exec(
      text.trim(),
    );
  return match?.[1];
}

export function normalisePmcid(text: string): string | undefined {
  const match = /^(?:.*\/)?(?:pmcid:?\s*)?(?:pmc)?\s*0*([1-9]\d{0,9})(?:\.\d+)?\/?$/i.exec(
    text.trim(),
  );
  return match ? `PMC${match[1]}` : undefined;
}

export function normalise(publication: { doi: string; pmid: string; pmcid: string }) {
  const doi = normaliseDoi(publication.doi);
  const pmid = normalisePmid(publication.pmid);
  const pmcid = normalisePmcid(publication.pmcid);
  return { ...(doi && { doi }), ...(pmid && { pmid }), ...(pmcid && { pmcid }) };
}

/** The bare iD when the text holds one with a correct check digit. */
export function normaliseOrcid(text: unknown): string | undefined {
  if (typeof text !== 'string') return undefined;
  const match =
    /^(?:https?:\/\/(?:www\.)?orcid\.org\/)?(\d{4})-?(\d{4})-?(\d{4})-?(\d{3}[\dX])\/?$/i.exec(
      text.trim(),
    );
  if (!match) return undefined;
  const digits = match.slice(1).join('').toUpperCase();
  let total = 0;
  for (const digit of digits.slice(0, 15)) total = (total + Number(digit)) * 2;
  const check = (12 - (total % 11)) % 11;
  if ((check === 10 ? 'X' : String(check)) !== digits[15]) return undefined;
  return digits.replace(/(.{4})(?=.)/g, '$1-');
}
