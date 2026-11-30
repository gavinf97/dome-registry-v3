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
    expect(parseEvent(JSON.stringify(event))).toEqual(event);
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
    expect(parseEvent(line)).toBeNull();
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
