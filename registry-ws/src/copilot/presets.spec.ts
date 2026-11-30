import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONSENT_VERSION, DISCLOSURE } from './disclosure';
import { MODEL_ID, OWN_KEY_PRESETS, PRESETS_CHECKED_ON } from './presets';

interface ModelsFile {
  checkedOn: string;
  ownKey: Record<string, string[]>;
}

describe('model presets', () => {
  it('are the same as in registry-copilot', () => {
    const path = join(__dirname, '../../../registry-copilot/copilot/models.json');
    const file = JSON.parse(readFileSync(path, 'utf8')) as ModelsFile;
    expect(Object.fromEntries(OWN_KEY_PRESETS.map((p) => [p.id, [...p.models]]))).toEqual(
      file.ownKey,
    );
    expect(PRESETS_CHECKED_ON).toBe(file.checkedOn);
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
