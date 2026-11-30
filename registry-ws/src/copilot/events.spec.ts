import { DETAIL_COUNT, isDetail } from './details-schema';
import { lines, parseEvent } from './events';

const answer = {
  type: 'answer',
  path: 'dataset/splits',
  value: 'v',
  quote: null,
  page: null,
  document: 0,
  quoteVerified: false,
};

describe('Copilot events', () => {
  it.each([
    { type: 'started', model: 'm', promptVersion: 'p', pages: 2, characters: 10 },
    { type: 'stage', stage: 'reading', message: 'Reading.' },
    { type: 'gate', isMachineLearning: true, reason: '' },
    answer,
    { ...answer, quote: 'q', page: 3, quoteVerified: true },
    { type: 'progress', done: 1, total: 21 },
    { type: 'usage', inputTokens: 1, outputTokens: 2, costUsd: null },
    { type: 'error', code: 'bad_pdf', message: 'm', fatal: true },
    { type: 'done', answers: 21 },
  ])('keeps $type unchanged', (event) => {
    expect(parseEvent(JSON.stringify(event), 'answers')).toEqual(event);
  });

  it.each([
    '',
    'x',
    'null',
    '[]',
    '{}',
    '{"type":"constructor"}',
    '{"type":"other"}',
    JSON.stringify({ ...answer, path: 'publication/title' }),
    JSON.stringify({ ...answer, extra: 1 }),
    JSON.stringify({ ...answer, value: 'x'.repeat(5001) }),
    JSON.stringify({ ...answer, page: -1 }),
    JSON.stringify({ type: 'error', code: 'other', message: 'm', fatal: true }),
    JSON.stringify({ type: 'usage', inputTokens: 1, outputTokens: 2, costUsd: -5 }),
    JSON.stringify({ type: 'done' }),
  ])('leaves out %p', (line) => {
    expect(parseEvent(line, 'answers')).toBeNull();
  });

  const detail = {
    type: 'detail',
    path: 'dataset/splits',
    key: 'validationUsed',
    value: 'yes',
    quote: null,
    page: null,
    document: 0,
    quoteVerified: false,
  };

  it('keeps a detail of a details run, and no answer', () => {
    expect(parseEvent(JSON.stringify(detail), 'details')).toEqual(detail);
    expect(parseEvent(JSON.stringify(detail), 'answers')).toBeNull();
    expect(parseEvent(JSON.stringify(answer), 'details')).toBeNull();
    expect(parseEvent('{"type":"done","answers":3}', 'details')).not.toBeNull();
  });

  it.each([
    { key: 'role' },
    { key: 'constructor' },
    { path: 'dataset/provenance' },
    { path: 'publication/title' },
    { value: 'maybe' },
    { value: true },
    { value: null },
    { key: undefined },
    { extra: 1 },
    { quote: 'x'.repeat(1001) },
    { page: -1 },
    { quoteVerified: 'yes' },
  ])('leaves out a detail with %p', (over) => {
    expect(parseEvent(JSON.stringify({ ...detail, ...over }), 'details')).toBeNull();
  });

  it('knows all details', () => expect(DETAIL_COUNT).toBe(61));

  it.each<[string, unknown, boolean]>([
    ['optimization/parameters/count', 1250, true],
    ['optimization/parameters/count', 0, true],
    ['optimization/parameters/count', '1250', false],
    ['optimization/parameters/count', 1.5, false],
    ['optimization/parameters/count', -1, false],
    ['optimization/parameters/count', 1e16, false],
    ['model/output/target', 'x', true],
    ['model/output/target', ' ', false],
    ['model/output/target', 'x'.repeat(1001), false],
    ['model/output/target', ['x'], false],
    ['model/output/types', ['x'], true],
    ['model/output/types', [], false],
    ['model/output/types', ['x', 1], false],
    ['model/output/types', Array(31).fill('x'), false],
    ['model/output/types', ['x'.repeat(201)], false],
    ['model/availability/links', ['https://example.org/x', 'http://example.org'], true],
    ['model/availability/links', ['javascript:alert(1)'], false],
    ['model/availability/links', ['ftp://example.org'], false],
    ['model/availability/links', ['https://u:p@example.org'], false],
    ['model/availability/links', ['example.org'], false],
    ['model/availability/licences', ['MIT', 'GPL-3.0-or-later'], true],
    ['model/availability/licences', ['MIT License'], false],
    ['model/availability/licences', 'MIT', false],
  ])('%s %p', (name, value, good) => {
    const at = name.lastIndexOf('/');
    expect(isDetail(name.slice(0, at), name.slice(at + 1), value)).toBe(good);
  });

  async function read(...chunks: string[]): Promise<string[]> {
    const source = async function* (): AsyncGenerator<Uint8Array> {
      for (const c of chunks) yield await Promise.resolve(Buffer.from(c, 'latin1'));
    };
    const out: string[] = [];
    for await (const line of lines(source())) out.push(line);
    return out;
  }

  it('joins pieces, also inside a character', async () => {
    expect(await read('{"a"', ':1}\n\n{"b', '":"\xc3', '\xa9"}\n{"c":2}')).toEqual([
      '{"a":1}',
      '{"b":"é"}',
      '{"c":2}',
    ]);
  });

  it('stops at a line or a stream that is too long', async () => {
    await expect(read('x'.repeat(70_000))).rejects.toThrow('too long');
    await expect(read(...Array<string>(100).fill('x'.repeat(60_000) + '\n'))).rejects.toThrow(
      'too long',
    );
  });
});
