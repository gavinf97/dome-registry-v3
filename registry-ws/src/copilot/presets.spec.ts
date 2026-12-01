import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONSENT_VERSION, DISCLOSURE } from './disclosure';
import { MODEL_ID, OWN_KEY_PRESETS } from './presets';

describe('model presets', () => {
  it('name the same services as registry-copilot', () => {
    const path = join(__dirname, '../../../registry-copilot/copilot/providers.py');
    const block = /OWN_KEY_PROVIDERS[^]*?DEFAULT_PROVIDERS/.exec(readFileSync(path, 'utf8'))![0];
    const ids = [...block.matchAll(/Provider\(\s*"([a-z]+)"/g)].map((m) => m[1]);
    expect(OWN_KEY_PRESETS.map((p) => p.id)).toEqual(ids);
  });

  it('link to the provider over https', () => {
    for (const p of OWN_KEY_PRESETS)
      for (const url of [p.keyUrl, p.modelsUrl]) expect(url).toMatch(/^https:\/\//);
  });

  it.each(['', 'a b', 'a/b', '../x', 'a\n', '-x', 'x'.repeat(101)])('refuses %p', (id) => {
    expect(MODEL_ID.test(id)).toBe(false);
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
    expect(text).not.toMatch(new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}!]`));
    expect(CONSENT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
  });
});
