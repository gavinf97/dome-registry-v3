/** A search in DOME Observatory. It reads the words and the years from its address, as Browse does. */
export function observatorySearch(q: string, from: number | null, to: number | null): string {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (from !== null || to !== null) params.set('year', `${from ?? ''}-${to ?? ''}`);
  const query = params.toString();
  return `https://observatory.dome-ml.org/search${query ? `?${query}` : ''}`;
}
