import type { AnswerProvenance, AnswerSource, Entry } from '../models';
import { authorshipOf } from './authorship';

const legacy = { v1Id: 'a', sourceHash: 'b' };
const from = (source: AnswerSource): { provenance: Record<string, AnswerProvenance> } => ({
  provenance: { 'dataset/splits': { source } },
});
const entry = (
  isAiGenerated: boolean | null,
  imported = false,
): Pick<Entry, 'legacy' | 'isAiGenerated'> => ({
  isAiGenerated,
  ...(imported ? { legacy } : {}),
});

describe('authorship', () => {
  it('is AI when a tool drafted any answer, also after a person accepted or edited it', () => {
    expect(authorshipOf(entry(false), from('copilot'))).toBe('ai');
    expect(authorshipOf(entry(false), from('agent_skill'))).toBe('ai');
    const edited = {
      provenance: { 'dataset/splits': { source: 'copilot' as const, edited: true } },
    };
    expect(authorshipOf(entry(false), edited)).toBe('ai');
  });

  it('is AI when only a detail was drafted', () => {
    const detail = {
      provenance: { 'dataset/splits#validationUsed': { source: 'copilot' as const } },
    };
    expect(authorshipOf(entry(false), detail)).toBe('ai');
  });

  it('is human when people wrote it on this site', () => {
    expect(authorshipOf(entry(false), from('manual'))).toBe('human');
    expect(authorshipOf(entry(false), from('curator'))).toBe('human');
  });

  it('follows the v1 record of an import and does not guess when there is none', () => {
    expect(authorshipOf(entry(true, true), from('v1_import'))).toBe('ai');
    expect(authorshipOf(entry(false, true), from('v1_import'))).toBe('human');
    expect(authorshipOf(entry(null, true), from('v1_import'))).toBe('unknown');
  });
});
