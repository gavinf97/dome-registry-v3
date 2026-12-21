import type { AppConfig } from '../config/configuration';
import { CopilotClient, NotStarted } from './upstream';

const KEY = `own-canary-${'k'.repeat(20)}`;
const config = { copilot: { url: 'http://registry-copilot:8000', sharedKey: 's'.repeat(40) } };
const client = new CopilotClient(config as unknown as AppConfig);

function answer(status: number, body: unknown) {
  return jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

afterEach(() => jest.restoreAllMocks());

describe('the models of an own address', () => {
  it('sends the address, the ticket and the key, and keeps only good names', async () => {
    const spy = answer(200, { models: ['gpt-6-luna', 'bad name', 5, 'org/model-1'] });
    await expect(client.models('https://llm.example.org/v1', KEY, 't.icket')).resolves.toEqual([
      'gpt-6-luna',
      'org/model-1',
    ]);
    const [url, init] = spy.mock.calls[0]!;
    expect((url as URL).href).toBe('http://registry-copilot:8000/models');
    const headers = init!.headers as Record<string, string>;
    expect(headers['X-Model-Key']).toBe(KEY);
    expect(headers['X-Copilot-Key']).toBe('s'.repeat(40));
    expect(JSON.parse(init!.body as string)).toEqual({
      baseUrl: 'https://llm.example.org/v1',
      ticket: 't.icket',
    });
  });

  it('passes on only sentences it knows', async () => {
    answer(502, { detail: 'The provider did not accept the key, so check it.' });
    await expect(client.models('https://api.openai.com/v1', KEY)).rejects.toEqual(
      new NotStarted(502, 'The provider did not accept the key, so check it.'),
    );
    answer(502, { detail: `secret ${KEY}` });
    const error = await client.models('https://api.openai.com/v1', KEY).catch((e: Error) => e);
    expect(error).toBeInstanceOf(NotStarted);
    expect((error as Error).message).not.toContain(KEY);
  });
});

describe('the health of the service', () => {
  const base = {
    status: 'ok',
    defaultModel: 'deepseek-flash',
    defaultAvailable: true,
    promptVersion: 'large@1.0.0',
    relayAvailable: false,
  };
  const fresh = () => new CopilotClient(config as unknown as AppConfig);

  it('reads the modes and their versions', async () => {
    const modes = [
      { id: 'large', label: 'Large model', version: '1.0.0' },
      { id: 'short-context', label: 'Short context', version: '1.1.0', more: 'left out' },
      { id: 'Bad id', label: 'Bad', version: '1.0.0' },
    ];
    answer(200, { ...base, modes });
    const health = await fresh().health();
    expect(health?.modes).toEqual([
      { id: 'large', label: 'Large model', version: '1.0.0' },
      { id: 'short-context', label: 'Short context', version: '1.1.0' },
    ]);
  });

  it('reads an older service, with no modes, as an empty list', async () => {
    answer(200, base);
    const health = await fresh().health();
    expect(health).toMatchObject({ defaultModel: 'deepseek-flash', modes: [] });
  });

  it('asks once for requests that come together, and keeps the answer for a while', async () => {
    const spy = answer(200, { ...base, modes: [] });
    const client = fresh();
    const [a, b] = await Promise.all([client.health(), client.health()]);
    await client.health();
    expect(a).toEqual(b);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
