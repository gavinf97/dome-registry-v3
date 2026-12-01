const RESOLVER = /^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i;
const DOI = /^10\.\d{4,9}\/[^\s<>"'`{}|\\^[\]]+$/;

const bare = (text: string): string =>
  text
    .trim()
    .replace(/^<|>$/g, '')
    .replace(RESOLVER, '')
    .replace(/^doi:\s*/i, '')
    .replace(RESOLVER, '')
    .replace(/[.,;*]+$/, '');

/** The address of a stored DOI, also one in a link or in Markdown. Undefined when it is not a DOI. */
export function doiUrl(stored: string): string | undefined {
  const markdown = /^\[([^\]]*)\]\((.*)\)$/s.exec(stored.trim());
  const doi = (markdown ? [markdown[2]!, markdown[1]!] : [stored])
    .map(bare)
    .find((d) => DOI.test(d) && !/\p{Cs}/u.test(d));
  // The marks that a browser would read as the start of a query or of a place on the page.
  return doi && `https://doi.org/${encodeURI(doi).replace(/[?#]/g, encodeURIComponent)}`;
}
