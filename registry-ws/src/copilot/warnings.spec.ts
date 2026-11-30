import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { explain, WARNINGS } from './warnings';

describe('Copilot warnings', () => {
  it('knows the same codes as the service', () => {
    const file = join(__dirname, '../../../registry-copilot/copilot/hostile.py');
    const block = /^MESSAGES = \{([\s\S]*?)^\}/m.exec(readFileSync(file, 'utf8'))![1]!;
    const codes = [...block.matchAll(/^ {4}"([a-z_]+)":/gm)].map((m) => m[1]);
    expect(codes.sort()).toEqual(Object.keys(WARNINGS).sort());
  });

  it('says each thing once, with its pages', () => {
    const found = explain([
      { code: 'ai_instructions', document: 0, page: 9 },
      { code: 'ai_instructions', document: 0, page: 2 },
      { code: 'ai_instructions', document: 1, page: 5 },
      { code: 'scan', document: 0, page: null },
      { code: 'constructor', document: 0, page: 1 },
    ]);
    expect(found).toEqual([
      { text: WARNINGS.ai_instructions, pages: [2, 9] },
      { text: WARNINGS.scan, pages: [] },
    ]);
  });
});
