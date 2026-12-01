import { DOME_FIELD_PATHS } from '../scoring/fields';
import { isReported } from '../scoring/score';
import { countStats, StatsRow } from './count';

const row = (over: Partial<StatsRow> = {}, provenance = ''): StatsRow => {
  const reported = DOME_FIELD_PATHS.map(
    (p) => p === 'dataset/provenance' && isReported(provenance),
  );
  return { journalId: null, year: '2024', reported, ...over };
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

  it('works with no entries and with nothing reported', () => {
    expect(countStats([]).bySection[0]).toMatchObject({ meanDone: 0 });
    expect(countStats([row({ reported: [] })]).byScore[0]).toEqual({ score: 0, count: 1 });
  });
});
