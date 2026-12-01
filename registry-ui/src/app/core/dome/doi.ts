const RESOLVER = /^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i;
const DOI = /^10\.\d{4,9}\/[^\s<>"'`{}|\\^[\]]+$/;

const bare = (text: string): string => text.trim().replace(RESOLVER, '').replace(/^doi:\s*/i, '').replace(/[.,;*]+$/, '');

/**
 * The address of a DOI, with the rules of the API. Empty when it is not one, such as "DOI pending".
 * Only for copies that do not come with a `doiUrl`.
 */
export function doiAddress(stored: string): string {
  const markdown = /^\[([^\]]*)\]\((.*)\)$/s.exec(stored.trim());
  const doi = (markdown ? [markdown[2], markdown[1]] : [stored]).map(bare).find((d) => DOI.test(d));
  return doi ? `https://doi.org/${encodeURI(doi).replace(/[?#]/g, encodeURIComponent)}` : '';
}
