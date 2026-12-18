import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAddress } from './address';
import {
  AI4EOSC_DISCLOSURE,
  builtinOf,
  CONSENT_VERSION,
  DISCLOSURE,
  OWN_DISCLOSURE,
} from './disclosure';
import { KNOWN_HOSTS, MODEL_ID, OWN_KEY_PRESETS, presetsFor, providerOf } from './presets';

const read = (path: string): string =>
  readFileSync(join(__dirname, '../../../', path), 'utf8').replace(/\r/g, '');

describe('model presets', () => {
  it('name the same services as registry-copilot', () => {
    const block = /KNOWN_PROVIDERS[^]*?\n\}/.exec(
      read('registry-copilot/copilot/providers.py'),
    )![0];
    const found = [
      ...block.matchAll(/"([a-z0-9.-]+)": Provider\(\s*"([a-z0-9]+)",[^]*?"(https:[^"]+)"/g),
    ];
    const profiles = new Map(found.map((m) => [m[1], m[2]]));
    expect(profiles).toEqual(KNOWN_HOSTS);
    const bases = found.map((m) => m[3]);
    for (const p of OWN_KEY_PRESETS) {
      const address = parseAddress(p.baseUrl);
      expect(address?.base).toBe(p.baseUrl);
      if (!KNOWN_HOSTS.has(address!.host)) continue;
      expect(bases).toContain(p.baseUrl);
      expect(KNOWN_HOSTS.get(address!.host)).toBe(p.id);
    }
    expect(new Set(OWN_KEY_PRESETS.map((p) => p.id)).size).toBe(OWN_KEY_PRESETS.length);
  });

  it('are all offered with the relay, and only the known ones without it', () => {
    expect(presetsFor(true)).toEqual(OWN_KEY_PRESETS);
    const without = presetsFor(false).map((p) => p.id);
    expect(without).toEqual(['openai', 'anthropic', 'gemini', 'mistral', 'deepseek']);
    expect(providerOf('api.x.ai')).toBe('xai');
    expect(providerOf('llm.example.org')).toBeUndefined();
  });

  it('are the hosts that the proxy of Copilot allows', () => {
    const lines = read('docker/egress/squid.conf').matchAll(
      /^acl model_hosts dstdomain -n (.+)$/gm,
    );
    const allowed = [...lines].flatMap((m) => m[1]!.split(' '));
    expect(allowed.sort()).toEqual([...KNOWN_HOSTS.keys()].sort());
  });

  it('link to the provider over https', () => {
    for (const p of OWN_KEY_PRESETS)
      for (const url of [p.keyUrl, p.modelsUrl]) expect(url).toMatch(/^https:\/\//);
  });

  const bad = ['', 'a b', 'a//b', '../x', 'a..b', 'a\n', '-x', '/x', 'x/', 'x'.repeat(201)];
  it.each(bad)('refuses the model %p', (id) => {
    expect(MODEL_ID.test(id)).toBe(false);
  });

  const good = ['a', 'org/model-1', '@cf/meta/llama-3.1-8b', 'a+b:latest', 'x'.repeat(200)];
  it.each(good)('allows the model %p', (id) => {
    expect(MODEL_ID.test(id)).toBe(true);
  });

  it('have the same model pattern as registry-copilot', () => {
    const source = /MODEL_ID = re\.compile\(\s*r"([^\n]+)"\s*\)/.exec(
      read('registry-copilot/copilot/providers.py'),
    )![1];
    expect(`^${source}$`).toBe(MODEL_ID.source.replaceAll('\\/', '/'));
  });
});

describe('disclosure', () => {
  it('names the facts a person needs', () => {
    const text = DISCLOSURE.join(' ');
    for (const fact of [
      'DeepSeek Flash',
      'Hangzhou DeepSeek Artificial Intelligence Co., Ltd.',
      'China',
      '10 February 2026',
      '29 April 2026',
      'train models',
      'no fixed period',
      'mainland China',
      'email addresses',
      'under review',
      'Check every answer',
    ])
      expect(text).toContain(fact);
    const own = OWN_DISCLOSURE.join(' ');
    for (const fact of ['host', 'your key', 'email addresses', 'Check every answer'])
      expect(own.toLowerCase()).toContain(fact.toLowerCase());
    const ai4eosc = AI4EOSC_DISCLOSURE.join(' ');
    for (const fact of [
      'Mistral',
      'Qwen',
      'IFCA-CSIC',
      'Spain',
      'European research infrastructure',
      'server logs',
      'train models',
      'not part of its legal terms',
      'passages',
      'email addresses',
      'under review',
      'Check every answer',
      '17 December 2026',
    ])
      expect(ai4eosc).toContain(fact);
    expect(text + own + ai4eosc).not.toMatch(
      new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}!]`),
    );
    expect(CONSENT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
  });

  it('reads the old choice default as DeepSeek', () => {
    expect(builtinOf('default')).toBe('deepseek');
    expect(builtinOf('ai4eosc')).toBe('ai4eosc');
    expect(builtinOf('own')).toBeUndefined();
  });
});
