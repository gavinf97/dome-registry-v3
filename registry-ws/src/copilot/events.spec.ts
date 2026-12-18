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
    { type: 'stage', stage: 'reviewing', message: 'Checking.' },
    { type: 'stage', stage: 'indexing', message: 'Finding the passages of the paper.' },
    { type: 'warning', code: 'hidden_text', message: 'm', document: 0, page: null },
    { type: 'warning', code: 'ai_instructions', message: 'm', document: 1, page: 4 },
    { type: 'review', kind: 'missed', paths: ['dataset/splits'], reason: '', changed: true },
    { type: 'review', kind: 'other_model', paths: ['model/output'], reason: '', changed: false },
    { type: 'publication', field: 'doi', value: '10.5555/x', page: 1 },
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
    JSON.stringify({ type: 'publication', field: 'journal', value: 'x', page: 1 }),
    JSON.stringify({ type: 'warning', code: 'other', message: 'm', document: 0, page: 1 }),
    JSON.stringify({ type: 'warning', code: 'scan', message: 'm', document: 0, page: 'x' }),
    JSON.stringify({
      type: 'warning',
      code: 'scan',
      message: 'm',
      document: 0,
      page: 1,
      text: 'x',
    }),
    JSON.stringify({
      type: 'review',
      kind: 'other',
      paths: ['dataset/splits'],
      reason: '',
      changed: true,
    }),
    JSON.stringify({ type: 'review', kind: 'missed', paths: [], reason: '', changed: true }),
    JSON.stringify({ type: 'review', kind: 'missed', paths: ['x/y'], reason: '', changed: true }),
    JSON.stringify({
      type: 'review',
      kind: 'missed',
      paths: 'dataset/splits',
      reason: '',
      changed: true,
    }),
    JSON.stringify({
      type: 'review',
      kind: 'missed',
      paths: ['dataset/splits'],
      reason: 'x'.repeat(301),
      changed: true,
    }),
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

  const parsed = (name: string, value: unknown): unknown => {
    const at = name.lastIndexOf('/');
    const over = { path: name.slice(0, at), key: name.slice(at + 1), value };
    return parseEvent(JSON.stringify({ ...detail, ...over }), 'details')?.value ?? null;
  };

  it.each<[string, unknown]>([
    ['optimization/parameters/count', 1250],
    ['optimization/parameters/count', 0],
    ['model/output/target', 'x'],
    ['model/output/types', ['x', 'y']],
    ['model/availability/links', ['https://example.org/x', 'http://example.org/']],
    ['model/availability/licences', ['MIT', 'GPL-3.0-or-later']],
    ['dataset/splits/validationUsed', 'not_applicable'],
  ])('keeps %s %p', (name, value) => expect(parsed(name, value)).toEqual(value));

  it('puts a value in the form it will be saved in', () => {
    expect(parsed('model/availability/links', ['https://Example.org'])).toEqual([
      'https://example.org/',
    ]);
    expect(parsed('model/output/types', ['  x ', 'x'])).toEqual(['x']);
  });

  it.each<[string, unknown]>([
    ['optimization/parameters/count', '1250'],
    ['optimization/parameters/count', 1.5],
    ['optimization/parameters/count', -1],
    ['optimization/parameters/count', 1e16],
    ['model/output/target', ' '],
    ['model/output/target', 'x'.repeat(1001)],
    ['model/output/target', ['x']],
    ['model/output/types', []],
    ['model/output/types', ['x', 1]],
    ['model/output/types', Array.from({ length: 31 }, (_, i) => `x${i}`)],
    ['model/output/types', ['x'.repeat(201)]],
    ['model/availability/links', ['javascript:alert(1)']],
    ['model/availability/links', ['ftp://example.org']],
    ['model/availability/links', ['https://u:p@example.org']],
    ['model/availability/links', ['example.org']],
    ['model/availability/licences', ['see the website']],
    ['model/availability/licences', 'MIT'],
  ])('leaves out %s %p', (name, value) => expect(parsed(name, value)).toBeNull());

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
