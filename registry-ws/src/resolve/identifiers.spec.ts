import {
  normaliseDoi,
  normaliseIds,
  normalisePmcid,
  normalisePmid,
  parseIdentifier,
} from './identifiers';

const show = (text: unknown): string => {
  const id = parseIdentifier(text);
  return id ? `${id.kind}:${id.value}` : 'none';
};

describe('reading identifiers', () => {
  it.each([
    // Bare, prefixed and linked DOIs
    ['10.1038/s41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['  10.1371/JOURNAL.PONE.0182391  ', 'doi:10.1371/journal.pone.0182391'],
    ['doi:10.1038/s41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['DOI: 10.1038/s41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['doi 10.1038/s41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['https://doi.org/10.1038/s41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['http://dx.doi.org/10.1038/s41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['HTTPS://DOI.ORG/10.1038/S41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['doi.org/10.1038/s41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['https://doi.org/doi:10.1038/s41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    // Percent-encoding
    ['https://doi.org/10.1038%2Fs41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['10.1038%2Fs41592-021-01205-4', 'doi:10.1038/s41592-021-01205-4'],
    ['10.1016/S0140-6736%2820%2930183-5', 'doi:10.1016/s0140-6736(20)30183-5'],
    ['10.1234/100%', 'doi:10.1234/100%'],
    // Trailing punctuation and brackets
    ['10.1038/s41592-021-01205-4.', 'doi:10.1038/s41592-021-01205-4'],
    ['10.1038/s41592-021-01205-4,;', 'doi:10.1038/s41592-021-01205-4'],
    ['(10.1038/s41592-021-01205-4)', 'doi:10.1038/s41592-021-01205-4'],
    ['[10.1038/s41592-021-01205-4].', 'doi:10.1038/s41592-021-01205-4'],
    ['<https://doi.org/10.1038/s41592-021-01205-4>', 'doi:10.1038/s41592-021-01205-4'],
    ['"10.1038/s41592-021-01205-4"', 'doi:10.1038/s41592-021-01205-4'],
    ['10.1016/0022-2836(81)90087-5', 'doi:10.1016/0022-2836(81)90087-5'],
    ['10.1016/s0140-6736(20)', 'doi:10.1016/s0140-6736(20)'],
    ['https://doi.org/10.1016/s0140-6736(20)', 'doi:10.1016/s0140-6736(20)'],
    [
      '10.1002/(SICI)1097-0258(19980815/30)17:15/16<1661::AID-SIM968>3.0.CO;2-2',
      'doi:10.1002/(sici)1097-0258(19980815/30)17:15/16<1661::aid-sim968>3.0.co;2-2',
    ],
    ['10.1038/s41592‑01205‐4', 'doi:10.1038/s41592-01205-4'],
    ['​10.1038/abc​', 'doi:10.1038/abc'],
    // Page suffixes and query strings
    ['10.3389/fgene.2020.00001/full', 'doi:10.3389/fgene.2020.00001'],
    ['10.1234/abc.pdf', 'doi:10.1234/abc'],
    ['10.1234/abc?utm=1', 'doi:10.1234/abc'],
    ['https://doi.org/10.1234/abc?utm=1#top', 'doi:10.1234/abc'],
    [
      'https://www.frontiersin.org/articles/10.3389/fgene.2020.00001/full',
      'doi:10.3389/fgene.2020.00001',
    ],
    [
      'https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0182391',
      'doi:10.1371/journal.pone.0182391',
    ],
    [
      'https://onlinelibrary.wiley.com/doi/abs/10.1002/advs.202000001',
      'doi:10.1002/advs.202000001',
    ],
    [
      'https://academic.oup.com/bioinformatics/article/doi/10.1093/bioinformatics/btaa123/5800000',
      'doi:10.1093/bioinformatics/btaa123',
    ],
    // PubMed
    ['30356217', 'pmid:30356217'],
    ['PMID: 30356217', 'pmid:30356217'],
    ['pmid30356217.', 'pmid:30356217'],
    ['0030356217', 'pmid:30356217'],
    ['https://pubmed.ncbi.nlm.nih.gov/30356217/', 'pmid:30356217'],
    ['https://pubmed.ncbi.nlm.nih.gov/30356217/?from=x', 'pmid:30356217'],
    ['(https://pubmed.ncbi.nlm.nih.gov/30356217)', 'pmid:30356217'],
    ['pubmed.ncbi.nlm.nih.gov/30356217', 'pmid:30356217'],
    ['https://www.ncbi.nlm.nih.gov/pubmed/30356217', 'pmid:30356217'],
    // PMC
    ['PMC5542613', 'pmcid:PMC5542613'],
    ['pmc5542613.2', 'pmcid:PMC5542613'],
    ['PMCID: PMC5542613', 'pmcid:PMC5542613'],
    ['https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5542613/', 'pmcid:PMC5542613'],
    ['https://pmc.ncbi.nlm.nih.gov/articles/PMC5542613/pdf/x.pdf', 'pmcid:PMC5542613'],
    // Europe PMC
    ['https://europepmc.org/article/MED/30356217', 'pmid:30356217'],
    ['https://europepmc.org/article/med/30356217', 'pmid:30356217'],
    ['https://europepmc.org/article/PMC/PMC5542613', 'pmcid:PMC5542613'],
    ['https://europepmc.org/articles/PMC5542613', 'pmcid:PMC5542613'],
    ['https://europepmc.org/article/PPR/PPR188088', 'ppr:PPR188088'],
    ['PPR188088', 'ppr:PPR188088'],
    // bioRxiv and medRxiv
    [
      'https://www.biorxiv.org/content/10.1101/2020.07.15.204214v2',
      'doi:10.1101/2020.07.15.204214',
    ],
    [
      'https://www.biorxiv.org/content/10.1101/2020.07.15.204214v2.full.pdf+html',
      'doi:10.1101/2020.07.15.204214',
    ],
    [
      'https://www.medrxiv.org/content/10.1101/2020.07.15.20154211v1.full-text',
      'doi:10.1101/2020.07.15.20154211',
    ],
    [
      'https://www.biorxiv.org/content/biorxiv/early/2020/07/15/2020.07.15.204214.full.pdf',
      'doi:10.1101/2020.07.15.204214',
    ],
    ['https://www.biorxiv.org/content/10.1101/012345v1', 'doi:10.1101/012345'],
    ['10.1101/2020.07.15.204214v3', 'doi:10.1101/2020.07.15.204214'],
    // The version is part of these DOIs
    ['10.21203/rs.3.rs-1000000/v1', 'doi:10.21203/rs.3.rs-1000000/v1'],
    ['10.20944/preprints202001.0001.v1', 'doi:10.20944/preprints202001.0001.v1'],
    // arXiv
    ['arXiv:1706.03762v5', 'doi:10.48550/arxiv.1706.03762'],
    ['1706.03762', 'doi:10.48550/arxiv.1706.03762'],
    ['https://arxiv.org/abs/1706.03762v7', 'doi:10.48550/arxiv.1706.03762'],
    ['https://arxiv.org/pdf/1706.03762.pdf', 'doi:10.48550/arxiv.1706.03762'],
    ['https://arxiv.org/abs/cs/0112017', 'doi:10.48550/arxiv.cs/0112017'],
    ['10.48550/arXiv.1706.03762', 'doi:10.48550/arxiv.1706.03762'],
  ])('reads %s', (text, expected) => {
    expect(show(text)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'n/a',
    'not a paper',
    '10.1038',
    '10.1038/',
    '10.12/too-short-prefix',
    '10.1234/..',
    '1234567890123',
    '0',
    'PMC',
    'see 10.1038/abc for more',
    '10.1038/abc and 10.1038/def',
    '10.1038/a"b',
    '10.1038/a b',
    'https://example.org/',
    'https://127.0.0.1/admin',
    'http://[::1]/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://europepmc.org/search?query=x',
    'https://www.biorxiv.org/about',
    'https://arxiv.org/list/cs/new',
    'x'.repeat(3000),
    null,
    undefined,
    42,
    { $ne: null },
    ['10.1038/abc'],
  ])('refuses %p', (text) => {
    expect(show(text)).toBe('none');
  });

  it('never keeps a character that could end a quoted search term', () => {
    for (const text of ['10.1234/x" OR DOI:"10.1', '10.1234/x\\', '10.1234/%22x', '10.1234/a%0Ab'])
      expect(normaliseDoi(text) ?? '').not.toMatch(/["\\\s]/);
  });

  it('gives the same answer when run on its own output', () => {
    for (const text of ['10.1101/2020.07.15.204214v2.full', 'https://doi.org/10.1234/a%252Fb']) {
      const once = normaliseDoi(text);
      expect(once).toBeDefined();
      expect(normaliseDoi(once)).toBe(once);
    }
  });

  it('does not take long on hostile text', () => {
    const started = Date.now();
    for (const text of [
      `10.1234/${'('.repeat(1900)}`,
      `10.1234/${')'.repeat(1900)}`,
      `10.1234/${'a.pdf/'.repeat(300)}`,
      'a.'.repeat(990),
      `https://${'a-'.repeat(900)}`,
      '%25'.repeat(660),
    ])
      parseIdentifier(text);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('fields of a publication', () => {
  it('reads each field for its own kind', () => {
    expect(
      normaliseIds({ doi: 'https://doi.org/10.1/X', pmid: '30356217', pmcid: '5542613' }),
    ).toEqual({ pmid: '30356217', pmcid: 'PMC5542613' });
    expect(normaliseIds({ doi: '10.1234/X', pmid: 'n/a', pmcid: '' })).toEqual({
      doi: '10.1234/x',
    });
    expect(normaliseIds({})).toEqual({});
  });

  it('does not read one kind as another', () => {
    expect(normalisePmid('PMC5542613')).toBeUndefined();
    expect(normalisePmid('10.1234/x')).toBeUndefined();
    expect(normaliseDoi('30356217')).toBeUndefined();
    expect(normalisePmcid('10.1234/x')).toBeUndefined();
    expect(normalisePmcid('PMC 5542613.1')).toBe('PMC5542613');
  });
});
