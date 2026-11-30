import { JournalIndex, ListedJournal } from './journal-index';
import { journalKey, normaliseIssn, searchText } from './journal-key';
import { readJournalList } from './journal-list';
import { PREPRINT_SERVERS, preprintServer } from './preprint-servers';

const row = (_id: string, name: string, over: Partial<ListedJournal> = {}): ListedJournal => {
  const base = {
    _id,
    name,
    issns: [],
    aliases: [],
    kind: 'journal' as const,
    active: false,
    ...over,
  };
  const names = [base.name, base.abbreviation ?? '', ...base.aliases];
  return { ...base, keys: [...new Set(names.map(journalKey).filter(Boolean))] };
};

describe('keys', () => {
  it.each([
    ['PLOS ONE', 'plosone'],
    ['PloS one', 'plosone'],
    ['Sādhanā', 'sadhana'],
    ['Food & function', 'foodandfunction'],
    ['Sensors (Basel, Switzerland)', 'sensorsbaselswitzerland'],
    ['中文', ''],
  ])('folds %s', (name, key) => expect(journalKey(name)).toBe(key));

  it('keeps words apart for searching', () => {
    expect(searchText('Food & function: a  Journal.')).toBe('food and function a journal');
  });

  it.each([
    ['1932-6203', '1932-6203'],
    ['19326203', '1932-6203'],
    ['0065-258x', '0065-258X'],
    ['1932-6204', null],
    ['x', null],
    [{ $ne: 1 }, null],
  ])('checks the ISSN %p', (value, expected) => expect(normaliseIssn(value)).toBe(expected));
});

describe('matching a journal', () => {
  const index = new JournalIndex([
    row('101285081', 'PloS one', { issns: ['1932-6203'], aliases: ['PLOS One'] }),
    row('2985248R', 'Medicine', { issns: ['0025-7974'] }),
    row('101470745', 'Medicine', { issns: ['1357-3039'] }),
    row('0337243', 'Shared one', { issns: ['0065-258X'] }),
    row('0337244', 'Shared two', { issns: ['0065-258X'] }),
    row('server:biorxiv', 'bioRxiv', { kind: 'preprint' }),
  ]);

  it.each([
    ['the NLM id', { nlmId: '101285081' }, '101285081'],
    ['the NLM id before an ISSN', { nlmId: '2985248R', issns: ['1932-6203'] }, '2985248R'],
    ['the NLM id of a server', { nlmId: '101680187' }, 'server:biorxiv'],
    ['an ISSN when the NLM id is unknown', { nlmId: '9999999', issns: ['1932-6203'] }, '101285081'],
    ['one name', { names: ['PLOS ONE'] }, '101285081'],
    ['several names of one journal', { names: ['Unknown', 'PLoS One'] }, '101285081'],
    ['a name two journals hold', { names: ['Medicine'] }, null],
    ['an ISSN two journals hold', { issns: ['0065-258X'] }, null],
    ['an ambiguous ISSN with a good name', { issns: ['0065-258X'], names: ['PLOS ONE'] }, null],
    ['ISSNs of two journals', { issns: ['1932-6203', '0025-7974'] }, null],
    ['names of two journals', { names: ['PLOS ONE', 'Shared one'] }, null],
    ['a name that is only similar', { names: ['PLOS'] }, null],
    ['an id that is not an NLM id', { nlmId: 'server:biorxiv' }, null],
    ['nothing', {}, null],
  ])('uses %s', (_, clues, expected) => expect(index.match(clues)).toBe(expected));
});

describe('searching', () => {
  const index = new JournalIndex([
    row('1', 'Bioinformatics (Oxford, England)', { abbreviation: 'Bioinformatics' }),
    row('2', 'BMC bioinformatics', { abbreviation: 'BMC Bioinformatics' }),
    row('3', 'Bioinformatics and biology insights', { active: true }),
    row('4', 'Journal of cheminformatics'),
    row('5', 'A (b.c)* journal', { issns: ['1932-6203'] }),
    row('6', 'Briefings in bioinformatics'),
  ]);
  const ids = (q: string, counts = new Map<string, number>()) =>
    index.search(q, 10, counts).map((j) => j._id);

  it('puts exact names first, then names that start with the text, then the rest', () => {
    expect(ids('Bioinformatics')).toEqual(['1', '3', '2', '6']);
    expect(ids('bmc bio')).toEqual(['2']);
    expect(ids('informatics')).toEqual(['3', '2', '4', '6', '1']);
  });

  it('uses the number of entries to break ties', () => {
    expect(ids('Bioinformatics', new Map([['6', 4]]))).toEqual(['1', '3', '6', '2']);
  });

  it('finds an ISSN and an id', () => {
    expect(ids('19326203')).toEqual(['5']);
    expect(ids('4')).toEqual(['4']);
  });

  it.each(['.*', '(b.c)*', '[a-z]+', '^A', '$', '\\', '(', '{"$gt":""}'])(
    'reads %p as plain text',
    (q) => {
      expect(() => ids(q)).not.toThrow();
    },
  );

  it('finds nothing for text with no letters', () => {
    expect(ids('.*')).toEqual([]);
    expect(ids('(b.c)*')).toContain('5');
  });

  it('keeps to the limit', () => {
    expect(index.search('i', 2, new Map())).toHaveLength(2);
  });
});

describe('the built list', () => {
  const list = readJournalList();
  const byId = new Map(list.rows.map((r) => [r._id, r]));

  it('matches its lock file and is large', () => {
    expect(list.rows.length).toBeGreaterThan(30_000);
    expect(list.rows.filter((r) => r.inObservatory).length).toBeGreaterThan(10_000);
  });

  it('holds one PLOS ONE with its three spellings', () => {
    const plos = byId.get('101285081')!;
    expect(plos.issns).toContain('1932-6203');
    expect([plos.name, plos.abbreviation, ...plos.aliases]).toEqual(
      expect.arrayContaining(['PloS one', 'PLoS One', 'PLOS One']),
    );
    expect(list.rows.filter((r) => r.keys.includes('plosone'))).toHaveLength(1);
  });

  it('holds the same preprint servers as the code', () => {
    const built = list.rows.filter((r) => r._id.startsWith('server:'));
    expect(built.map((r) => r._id)).toEqual(PREPRINT_SERVERS.map((s) => s.id));
    for (const server of PREPRINT_SERVERS) {
      const listed = byId.get(server.id)!;
      expect(listed.nlmIds).toEqual(server.nlmId ? [server.nlmId] : []);
      expect(listed.kind).toBe('preprint');
      for (const name of server.names) expect(listed.keys).toContain(journalKey(name));
      if (server.nlmId) expect(byId.has(server.nlmId)).toBe(false);
    }
  });

  it('answers a search quickly', () => {
    const index = new JournalIndex(list.rows.map((r) => ({ ...r, active: false })));
    const started = Date.now();
    expect(index.search('plos one', 20, new Map())[0]?._id).toBe('101285081');
    expect(index.search('journal of', 20, new Map())).toHaveLength(20);
    expect(Date.now() - started).toBeLessThan(1500);
    expect(index.match({ names: ['Medicine'] })).toBeNull();
  });
});

describe('preprint servers', () => {
  it.each([
    [['bioRxiv'], '10.1101/2020.07.15.204214', 'server:biorxiv'],
    [['medRxiv'], '10.1101/2020.07.15.20154211', 'server:medrxiv'],
    [['Unknown'], '10.1101/2020.07.15.204214', null],
    [[], '10.21203/rs.3.rs-1/v1', 'server:research-square'],
    [[], '10.48550/arxiv.1706.03762', 'server:arxiv'],
    [['Authorea'], '10.22541/au.1', null],
    [[], undefined, null],
  ])('knows %p %p', (names, doi, id) => expect(preprintServer(names, doi)).toBe(id));
});
