import { journalKey } from './journal-key';

interface PreprintServer {
  id: string;
  /** Names that Europe PMC and Crossref use. */
  names: string[];
  /** The id of the NLM record for the server, where there is one. */
  nlmId?: string;
  /** DOI prefixes used by this server alone. */
  doiPrefixes: string[];
}

/** tools/journals/build.py holds the same list. A test compares the two through the built file. */
export const PREPRINT_SERVERS: readonly PreprintServer[] = [
  {
    id: 'server:arxiv',
    names: ['arXiv', 'arXiv (Cornell University)'],
    nlmId: '101759493',
    doiPrefixes: ['10.48550/'],
  },
  {
    id: 'server:biorxiv',
    names: ['bioRxiv', 'bioRxiv (Cold Spring Harbor Laboratory)'],
    nlmId: '101680187',
    doiPrefixes: [],
  },
  {
    id: 'server:chemrxiv',
    names: ['ChemRxiv'],
    nlmId: '101720906',
    doiPrefixes: ['10.26434/chemrxiv'],
  },
  {
    id: 'server:medrxiv',
    names: ['medRxiv', 'medRxiv (Cold Spring Harbor Laboratory)'],
    nlmId: '101767986',
    doiPrefixes: [],
  },
  {
    id: 'server:osf',
    names: ['OSF Preprints', 'OSF', 'Open Science Framework'],
    doiPrefixes: ['10.31219/osf.io'],
  },
  {
    id: 'server:preprints-org',
    names: ['Preprints.org', 'Preprints', 'Preprints (Basel)'],
    nlmId: '101762419',
    doiPrefixes: ['10.20944/preprints'],
  },
  {
    id: 'server:research-square',
    names: ['Research Square', 'ResearchSquare'],
    nlmId: '101768035',
    doiPrefixes: ['10.21203/rs.'],
  },
  {
    id: 'server:ssrn',
    names: ['SSRN', 'SSRN Electronic Journal', 'Social Science Research Network'],
    nlmId: '101768030',
    doiPrefixes: ['10.2139/ssrn'],
  },
];

const BY_NAME = new Map(PREPRINT_SERVERS.flatMap((s) => s.names.map((n) => [journalKey(n), s.id])));

export const SERVER_BY_NLM_ID: ReadonlyMap<string, string> = new Map(
  PREPRINT_SERVERS.flatMap((s) => (s.nlmId ? [[s.nlmId, s.id] as const] : [])),
);

/** For a record already known to be a preprint. The name counts before the DOI prefix. */
export function preprintServer(names: string[], doi?: string): string | null {
  for (const name of names) {
    const id = BY_NAME.get(journalKey(name));
    if (id) return id;
  }
  const server = PREPRINT_SERVERS.find((s) => s.doiPrefixes.some((p) => doi?.startsWith(p)));
  return server?.id ?? null;
}
