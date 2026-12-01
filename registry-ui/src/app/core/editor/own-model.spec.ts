import { addressProblem, hostOf, keyProblem, modelProblem, tidyAddress } from './own-model';

const preset = { id: 'a', label: 'A', baseUrl: 'https://api.example.org/v1', keyUrl: '', modelsUrl: '' };
const open = { presets: [preset], customHosts: true };
const closed = { presets: [preset], customHosts: false };

describe('the address of an own model', () => {
  it('can be any https host', () => {
    for (const address of ['https://api.example.org/v1', ' https://models.example.net:443/openai/v1/ ', 'https://a.b.example.com'])
      expect(addressProblem(address, open)).toBe('');
  });

  it.each([
    ['', 'Give the API address'],
    ['api.example.org/v1', 'https://'],
    ['http://api.example.org/v1', 'https://'],
    ['https:api.example.org', 'https://'],
    ['ftp://api.example.org', 'https://'],
    ['https://me:word@api.example.org/v1', 'name and password'],
    ['https://@api.example.org/v1', 'name and password'],
    ['https://api.example.org/v1?key=1', '?'],
    ['https://api.example.org/v1#a', '#'],
    ['https://127.0.0.1/v1', 'name of the host'],
    ['https://2130706433/v1', 'name of the host'],
    ['https://0x7f.1/v1', 'name of the host'],
    ['https://[::1]/v1', 'name of the host'],
    ['https://localhost/v1', 'name of the host'],
    ['https://api.example.org/v1/chat/completions', 'Leave out'],
    [`https://api.example.org/${'a'.repeat(200)}`, '200 characters'],
  ])('refuses %s', (address, text) => {
    expect(addressProblem(address, open)).toContain(text);
  });

  it('is one of the listed hosts when no other can be called', () => {
    expect(addressProblem('https://api.example.org/v2', closed)).toBe('');
    expect(addressProblem('https://api.example.net/v1', closed)).toContain('listed hosts');
  });

  it('gives the host that the agreement names', () => {
    expect(hostOf('https://API.example.org/v1')).toBe('api.example.org');
    expect(hostOf('http://api.example.org')).toBe('');
    expect(hostOf('https://')).toBe('');
    expect(tidyAddress(' https://api.example.org/v1// ')).toBe('https://api.example.org/v1');
  });
});

describe('the name of an own model', () => {
  it('can hold what providers use', () => {
    for (const name of ['gpt-x', 'org/model-70b', '@cf/meta/llama-3.1-8b', 'a+b', 'model:free', 'x_y'])
      expect(modelProblem(name)).toBe('');
  });

  it.each(['', 'two words', 'a//b', 'a..b', '../a', 'a/', 'naïve', 'a'.repeat(201)])('refuses "%s"', (name) => {
    expect(modelProblem(name)).not.toBe('');
  });
});

it('a key has no spaces', () => {
  expect(keyProblem('not-a-real-key')).toBe('');
  expect(keyProblem('')).toContain('Give');
  expect(keyProblem('two words here')).toContain('spaces');
});
