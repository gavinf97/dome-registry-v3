import { DOME_FIELD_PATHS } from '../scoring/fields';
import { isReported } from '../scoring/score';
import { countJournal, countStats, StatsRow } from './count';

const row = (over: Partial<StatsRow> = {}, provenance = ''): StatsRow => {
  const reported = DOME_FIELD_PATHS.map(
    (p) => p === 'dataset/provenance' && isReported(provenance),
  );
  return { journalId: null, year: '2024', authorship: 'human', reported, ...over };
};

describe('countStats', () => {
  it('counts entries, journals, years, scores and fields', () => {
    const stats = countStats([
      row({ journalId: 'a' }, 'UniProt'),
      row({ journalId: 'a', year: ' 2023 ' }, 'not reported'),
      row({ journalId: 'b', year: '' }, 'No'),
      row(),
    ]);
    expect(stats).toMatchObject({
      entries: 4,
      journals: 2,
      byYear: [
        { year: '2023', count: 1 },
        { year: '2024', count: 2 },
      ],
    });
    expect(stats.byScore).toHaveLength(22);
    expect(stats.byScore.slice(0, 2)).toEqual([
      { score: 0, count: 2 },
      { score: 1, count: 2 },
    ]);
    const dataset = stats.bySection.find((s) => s.section === 'dataset');
    expect(dataset?.meanDone).toBe(0.5);
    expect(dataset?.fields[0]).toEqual({ field: 'provenance', reportedShare: 0.5 });
  });

  it('counts authorship, means and top journals, and they add up', () => {
    const rows = [
      row({ journalId: '101596872' }, 'UniProt'),
      row({ journalId: '101596872', authorship: 'ai' }),
      row({ journalId: 'b', authorship: 'ai', year: '2023' }, 'PDB'),
      row({ year: '' }, 'PDB'),
    ];
    const stats = countStats(rows, new Map([['101596872', 'GigaScience']]));
    expect(stats).toMatchObject({
      meanScore: 0.75,
      authorship: { ai: 2, human: 2 },
      authorshipByYear: [
        { year: '2023', ai: 1, human: 0 },
        { year: '2024', ai: 1, human: 1 },
      ],
      meanByYear: [
        { year: '2023', mean: 1, entries: 1 },
        { year: '2024', mean: 0.5, entries: 2 },
      ],
      topJournals: [
        { id: '101596872', name: 'GigaScience', entries: 2, meanScore: 0.5, usesRegistry: true },
        { id: 'b', name: 'b', entries: 1, meanScore: 1, usesRegistry: false },
      ],
    });
    const many = Array.from({ length: 30 }, (_, i) => row({ journalId: `j${i}` }));
    expect(countStats(many).topJournals).toHaveLength(20);
    expect(countStats(many).journals).toBe(30);
    expect(countJournal(rows.slice(0, 2))).toMatchObject({
      entries: 2,
      meanScore: 0.5,
      authorship: { ai: 1, human: 1 },
      byYear: [{ year: '2024', ai: 1, human: 1 }],
    });
    expect(countJournal([])).toMatchObject({ entries: 0, meanScore: 0, byYear: [] });
  });

  it('works with no entries and with nothing reported', () => {
    expect(countStats([]).bySection[0]).toMatchObject({ meanDone: 0 });
    expect(countStats([row({ reported: [] })]).byScore[0]).toEqual({ score: 0, count: 1 });
  });
});
