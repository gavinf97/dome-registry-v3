import type { AnswerProvenance, AnswerSource, Entry } from '../models';
import { authorshipOf } from './authorship';

const legacy = { v1Id: 'a', sourceHash: 'b' };
const from = (source: AnswerSource): { provenance: Record<string, AnswerProvenance> } => ({
  provenance: { 'dataset/splits': { source } },
});
const entry = (
  isAiGenerated: boolean | null,
  imported = false,
): Pick<Entry, 'legacy' | 'isAiGenerated' | 'journalId'> => ({
  isAiGenerated,
  journalId: null,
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

  it('follows the v1 record of an import, and counts one without as AI assisted', () => {
    expect(authorshipOf(entry(true, true), from('v1_import'))).toBe('ai');
    expect(authorshipOf(entry(false, true), from('v1_import'))).toBe('human');
    expect(authorshipOf(entry(null, true), from('v1_import'))).toBe('ai');
  });

  describe('of an import with no record, for a journal that wrote its entries by hand', () => {
    const none = entry(null, true);
    it.each(['101596872', '101775049'])('is human for the journal %s', (journalId) => {
      expect(authorshipOf({ ...none, journalId }, from('v1_import'))).toBe('human');
      expect(authorshipOf({ ...none, journalId }, from('copilot'))).toBe('ai');
      expect(authorshipOf({ ...none, journalId, isAiGenerated: true }, from('v1_import'))).toBe(
        'ai',
      );
    });

    it.each([
      ['GigaScience', 'human'],
      [' *GIGASCIENCE Database* ', 'human'],
      ['Gigabyte\n', 'human'],
      ['GigaByte (Hong Kong, China)', 'human'],
      ['GigaScience Press', 'ai'],
      ['Giga Science', 'ai'],
      ['', 'ai'],
      [7, 'ai'],
      [null, 'ai'],
    ])('reads the journal name %j as %s', (journal, expected) => {
      const revision = { ...from('v1_import'), publication: { journal: journal as string } };
      expect(authorshipOf(none, revision)).toBe(expected);
      const imported = { ...none, legacy: { ...legacy, journalText: journal as string } };
      expect(authorshipOf(imported, from('v1_import'))).toBe(expected);
    });
  });
});
