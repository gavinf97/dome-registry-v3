import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JournalIndex, ListedJournal } from '../journals/journal-index';
import type { JournalsService } from '../journals/journals.service';
import { Crossref, toPaper as crossrefPaper } from './crossref';
import { EuropePmc, queryFor, toPaper as epmcPaper } from './europe-pmc';
import { HttpClient } from './http-client';
import { ResolverService } from './resolver.service';

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const journal = (over: Partial<ListedJournal> & { _id: string; name: string }): ListedJournal => ({
  issns: [],
  aliases: [],
  keys: [],
  kind: 'journal',
  active: false,
  ...over,
});

const index = new JournalIndex([
  journal({ _id: '101285081', name: 'PloS one', issns: ['1932-6203'], keys: ['plosone'] }),
  journal({
    _id: '101215604',
    name: 'Nature methods',
    issns: ['1548-7091'],
    keys: ['naturemethods'],
  }),
  journal({ _id: 'server:biorxiv', name: 'bioRxiv', kind: 'preprint', keys: ['biorxiv'] }),
]);
const journals = {
  match: (clues: Parameters<JournalIndex['match']>[0]) => Promise.resolve(index.match(clues)),
  get: (id: string) => {
    const j = index.get(id);
    return Promise.resolve(j ? { id, name: j.name, active: j.active } : null);
  },
} as unknown as JournalsService;

type Answer = { body?: string; status?: number; type?: string; location?: string; fail?: boolean };

/** Answers fetch from a list, one for each call to a host. */
function setUp(answers: { epmc?: Answer[]; crossref?: Answer[]; xml?: Answer[] }) {
  const calls: URL[] = [];
  const left = {
    epmc: [...(answers.epmc ?? [])],
    crossref: [...(answers.crossref ?? [])],
    xml: [...(answers.xml ?? [])],
  };
  const spy = jest.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push(url);
    expect(init).toMatchObject({ method: 'GET', redirect: 'manual' });
    expect(JSON.stringify(init?.headers)).not.toContain('@');
    const list = url.pathname.endsWith('fullTextXML')
      ? left.xml
      : url.hostname === 'www.ebi.ac.uk'
        ? left.epmc
        : left.crossref;
    const a = list.shift() ?? { fail: true };
    if (a.fail) return Promise.reject(new TypeError('network'));
    return Promise.resolve(
      new Response(a.body ?? '', {
        status: a.status ?? 200,
        headers: {
          'content-type': a.type ?? (list === left.xml ? 'application/xml' : 'application/json'),
          ...(a.location ? { location: a.location } : {}),
        },
      }),
    );
  });
  const http = new HttpClient();
  const resolver = new ResolverService(new EuropePmc(http), new Crossref(http), journals);
  return { calls, resolver, spy };
}

const NONE: Answer = { body: fixture('epmc-none.json') };
const ARTICLE: Answer = { body: fixture('epmc-article.json') };

describe('looking up a paper', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('fills a paper from Europe PMC and finds its journal by NLM id', async () => {
    const { resolver, calls } = setUp({ epmc: [ARTICLE] });
    const found = await resolver.resolve('https://doi.org/10.1371/JOURNAL.PONE.0182391.');
    expect(found).toEqual({
      publication: {
        title:
          'Population-based prevalence, incidence, and disease burden of autoimmune hepatitis in South Korea',
        authors: 'Example A, Sample BC',
        journal: 'PloS one',
        year: '2017',
        doi: '10.1371/journal.pone.0182391',
        pmid: '28771543',
        pmcid: 'PMC5542613',
        tags: [],
      },
      journalId: '101285081',
      journalStatus: 'resolved',
      openAccess: true,
      licence: 'cc by',
      fullText: true,
      normalised: {
        doi: '10.1371/journal.pone.0182391',
        pmid: '28771543',
        pmcid: 'PMC5542613',
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.origin).toBe('https://www.ebi.ac.uk');
    expect(calls[0]!.searchParams.get('query')).toBe('DOI:"10.1371/journal.pone.0182391"');
  });

  it('keeps answers for a while and asks once for calls at the same time', async () => {
    const { resolver, calls } = setUp({ epmc: [ARTICLE] });
    await Promise.all([resolver.resolve('PMC5542613'), resolver.resolve('pmc5542613')]);
    await resolver.resolve('PMC5542613');
    expect(calls).toHaveLength(1);
  });

  it('ignores a record that does not carry the identifier asked for', async () => {
    const { resolver } = setUp({
      epmc: [ARTICLE],
      crossref: [{ status: 404, type: 'text/plain' }],
    });
    expect(await resolver.resolve('10.1371/journal.pone.0000001')).toBeNull();
  });

  it('marks a paper that is not open', async () => {
    const { resolver } = setUp({ epmc: [{ body: fixture('epmc-closed.json') }] });
    const found = await resolver.resolve('34316068');
    expect(found).toMatchObject({ openAccess: false, fullText: false, journalId: '101215604' });
    expect(found).not.toHaveProperty('licence');
  });

  it('says when a journal is not in the list', async () => {
    const { resolver } = setUp({ epmc: [{ body: fixture('epmc-pmc-only.json') }] });
    expect(await resolver.resolve('PMC10050823')).toMatchObject({
      journalId: null,
      journalStatus: 'unlisted',
      publication: { journal: 'Sādhanā' },
    });
  });

  it.each(['epmc', 'crossref'])(
    'gives a preprint the server as its journal, from %s',
    async (by) => {
      const { resolver } = setUp(
        by === 'epmc'
          ? { epmc: [{ body: fixture('epmc-preprint.json') }] }
          : { epmc: [NONE], crossref: [{ body: fixture('crossref-preprint.json') }] },
      );
      expect(await resolver.resolve('10.1101/2020.07.15.204214v1')).toMatchObject({
        journalId: 'server:biorxiv',
        journalStatus: 'preprint',
        publication: { journal: 'bioRxiv', year: '2020' },
      });
    },
  );

  it('asks Crossref when Europe PMC has nothing, and finds the journal by ISSN', async () => {
    const { resolver, calls } = setUp({
      epmc: [NONE],
      crossref: [{ body: fixture('crossref-article.json') }],
    });
    expect(await resolver.resolve('10.1371/journal.pone.0182391')).toMatchObject({
      journalId: '101285081',
      journalStatus: 'resolved',
      openAccess: true,
      licence: 'cc by',
      fullText: false,
      normalised: { doi: '10.1371/journal.pone.0182391' },
      publication: { authors: 'Example A, Sample BC, The Test Group', year: '2017' },
    });
    expect(calls[1]!.href).toBe('https://api.crossref.org/works/10.1371%2Fjournal.pone.0182391');
  });

  it('leaves a conference paper without a journal', async () => {
    const { resolver } = setUp({
      epmc: [NONE],
      crossref: [{ body: fixture('crossref-proceedings.json') }],
    });
    expect(await resolver.resolve('10.1109/cvpr.2016.90')).toMatchObject({
      journalId: null,
      journalStatus: 'unlisted',
    });
  });

  it('tries once more after a fault', async () => {
    const { resolver, calls } = setUp({ epmc: [{ status: 502 }, ARTICLE] });
    expect(await resolver.resolve('PMC5542613')).toMatchObject({ journalId: '101285081' });
    expect(calls).toHaveLength(2);
  });

  it('asks Crossref when Europe PMC is away, and keeps that answer for a short time', async () => {
    const { resolver } = setUp({
      epmc: [{ fail: true }, { fail: true }, ARTICLE],
      crossref: [{ body: fixture('crossref-article.json') }],
    });
    const ask = () => resolver.resolve('10.1371/journal.pone.0182391');
    expect((await ask())!.normalised).toEqual({ doi: '10.1371/journal.pone.0182391' });
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 31_000);
    expect((await ask())!.normalised).toMatchObject({ pmid: '28771543' });
  });

  it('answers 503, and does not remember it, when a source was away and none found the paper', async () => {
    const { resolver } = setUp({
      epmc: [{ fail: true }, { fail: true }, ARTICLE],
      crossref: [{ status: 404 }],
    });
    const ask = () => resolver.resolve('10.1371/journal.pone.0182391');
    await expect(ask()).rejects.toThrow(ServiceUnavailableException);
    expect(await ask()).toMatchObject({ journalId: '101285081' });
  });

  it.each([
    ['another host', { status: 302, location: 'https://example.org/x' }],
    ['a private address', { status: 302, location: 'http://127.0.0.1/' }],
    ['a page', { body: '<html>', type: 'text/html' }],
    ['broken JSON', { body: '{"hitCount":' }],
    ['a list', { body: '[]' }],
    ['an answer of the wrong form', { body: '{"hitCount":"1","resultList":[]}' }],
    ['an answer that is too large', { body: `{"a":"${'x'.repeat(4_100_000)}"}` }],
  ] as [string, Answer][])('refuses %s', async (_, answer) => {
    const { resolver, calls } = setUp({ epmc: [answer, answer] });
    await expect(resolver.resolve('PMC5542613')).rejects.toThrow('could not look up');
    expect(calls.every((c) => c.origin === 'https://www.ebi.ac.uk')).toBe(true);
  });

  it('survives fields of the wrong type', async () => {
    const result = {
      source: 'MED',
      pmid: '1',
      title: 'A <i>title</i> &lt;b&gt;&amp;&lt;/b&gt;\u0000\n x',
      authorString: { $gt: '' },
      pubYear: '99999',
      journalInfo: { journal: { title: 5, nlmid: ['101285081'], issn: {} } },
      bookOrReportDetails: 'x',
      license: 7,
    };
    const { resolver } = setUp({
      epmc: [{ body: JSON.stringify({ hitCount: 1, resultList: { result: [null, 3, result] } }) }],
    });
    expect(await resolver.resolve('1')).toMatchObject({
      publication: { title: 'A title & x', authors: '', year: '', journal: '' },
      journalStatus: 'none',
      openAccess: false,
    });
  });

  it('asks nothing for text that is not an identifier', async () => {
    const { resolver, spy } = setUp({});
    expect(await resolver.resolve('https://127.0.0.1/admin')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('refuses a value that could change the search', () => {
    expect(() => queryFor({ kind: 'doi', value: '10.1/x" OR "y' })).toThrow();
  });
});

describe('open full text', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());
  const xml = { body: fixture('article.xml'), type: 'application/xml' };

  it('returns text for an open paper', async () => {
    const { resolver, calls } = setUp({ epmc: [ARTICLE], xml: [xml] });
    expect(await resolver.fullText('PMC5542613.1')).toContain('We trained a model.');
    expect(calls[1]!.pathname).toBe('/europepmc/webservices/rest/PMC5542613/fullTextXML');
  });

  it.each([
    ['the paper is not open', { epmc: [{ body: ARTICLE.body!.replace('"Y"', '"N"') }] }],
    ['there is no such paper', { epmc: [NONE] }],
    ['there is no file', { epmc: [ARTICLE], xml: [{ status: 404 }] }],
    [
      'the file is not XML',
      { epmc: [ARTICLE], xml: [{ type: 'text/html' }, { type: 'text/html' }] },
    ],
  ])('returns null when %s', async (_, answers) => {
    const { resolver } = setUp(answers);
    expect(await resolver.fullText('PMC5542613')).toBeNull();
  });

  it.each(['', '../search', 'MED/1', 'PMC1/../..'])('refuses the id %p', async (id) => {
    const { resolver, spy } = setUp({});
    expect(await resolver.fullText(id)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('the HTTP client', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([['..'], ['.'], ['']])('refuses the path segment %p', async (segment) => {
    const { spy } = setUp({});
    await expect(
      new HttpClient().get('crossref', {
        segments: [segment],
        accept: 'application/json',
        maxBytes: 10,
        timeoutMs: 10,
      }),
    ).rejects.toThrow();
    expect(spy).not.toHaveBeenCalled();
  });

  it('keeps text a person typed inside one path segment', async () => {
    const { spy } = setUp({ crossref: [{ status: 404 }] });
    await new HttpClient().get('crossref', {
      segments: ['@example.org/../x?y=1#z'],
      accept: 'application/json',
      maxBytes: 10,
      timeoutMs: 1000,
    });
    expect((spy.mock.calls[0]![0] as URL).href).toBe(
      'https://api.crossref.org/works/%40example.org%2F..%2Fx%3Fy%3D1%23z',
    );
  });

  it('gives up at the time limit', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        (_, init) =>
          new Promise((__, reject) =>
            init!.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
          ),
      );
    const started = Date.now();
    await expect(
      new HttpClient().get('crossref', {
        segments: ['x'],
        accept: 'application/json',
        maxBytes: 10,
        timeoutMs: 50,
      }),
    ).rejects.toThrow('did not answer');
    expect(Date.now() - started).toBeLessThan(300);
  });
});

/** Reaches the real services. Run with REGISTRY_LIVE_LOOKUP=1. */
const live = process.env.REGISTRY_LIVE_LOOKUP === '1' ? describe : describe.skip;
live('the real services', () => {
  it('finds a paper and its journal', async () => {
    const http = new HttpClient();
    const resolver = new ResolverService(new EuropePmc(http), new Crossref(http), journals);
    const found = await resolver.resolve('10.1371/journal.pone.0182391');
    expect(found).toMatchObject({ journalId: '101285081', journalStatus: 'resolved' });
  }, 60_000);
});

describe('author ORCID iDs', () => {
  const ORCID = '0000-0002-1825-0097';
  const WITH_X = '0000-0002-9079-593X';

  it('reads them from the author list of Europe PMC', () => {
    const record = JSON.parse(fixture('epmc-article.json')) as {
      resultList: { result: Record<string, unknown>[] };
    };
    const r = {
      ...record.resultList.result[0],
      authorList: {
        author: [
          { fullName: 'Example A', authorId: { type: 'ORCID', value: ORCID } },
          { fullName: 'Sample B', authorId: { type: 'ORCID', value: '0000-0002-9079-593x' } },
          { fullName: 'Other C', authorId: { type: 'OTHER', value: '0000-0001-5109-3700' } },
          { fullName: 'Wrong D', authorId: { type: 'ORCID', value: '0000-0002-1825-0098' } },
          { fullName: 'Again A', authorId: { type: 'ORCID', value: ORCID } },
          { fullName: 'None E' },
          'not an author',
        ],
      },
    };
    expect(epmcPaper(r)?.publication.authorOrcids).toEqual([ORCID, WITH_X]);
  });

  it('reads them from the authors of Crossref, with or without the address', () => {
    const record = JSON.parse(fixture('crossref-article.json')) as {
      message: Record<string, unknown>;
    };
    const m: Record<string, unknown> = {
      ...record.message,
      author: [
        { given: 'Ada', family: 'Example', ORCID: `http://orcid.org/${ORCID}` },
        { given: 'Ben', family: 'Sample', ORCID: `https://orcid.org/${WITH_X}/` },
        { given: 'Cy', family: 'Odd', ORCID: 'https://example.org/0000-0001-5109-3700' },
        { name: 'The Test Group' },
      ],
    };
    const paper = crossrefPaper(m, String(m.DOI).toLowerCase());
    expect(paper?.publication.authorOrcids).toEqual([ORCID, WITH_X]);
    expect(paper?.publication.authors).toBe('Example A, Sample B, Odd C, The Test Group');
  });

  it('leaves the field out when there are none', () => {
    const record = JSON.parse(fixture('epmc-article.json')) as {
      resultList: { result: Record<string, unknown>[] };
    };
    expect(epmcPaper(record.resultList.result[0]!)?.publication).not.toHaveProperty(
      'authorOrcids',
    );
  });
});
