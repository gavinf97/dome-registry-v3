/** The page of a journal in DOME Observatory, which knows it by its exact name. */
export function observatoryLink(name: string): string {
  return `https://observatory.dome-ml.org/journals?j=${encodeURIComponent(name)}`;
}
