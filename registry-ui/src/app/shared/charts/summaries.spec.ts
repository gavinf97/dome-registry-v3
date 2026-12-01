import { scoresSummary, yearsSummary } from './summaries';

describe('chart summaries', () => {
  it('name the span and the largest year with both kinds', () => {
    expect(yearsSummary([{ label: '2023', ai: 1, human: 2 }, { label: '2024', ai: 1200, human: 1 }])).toBe(
      'Entries by year of the paper, 2023 to 2024. Most are from 2024 with 1,201 entries, 1,200 of them AI assisted and 1 by people.',
    );
    expect(yearsSummary([])).toBe('No entry has a year.');
  });

  it('leave out scores that no entry has', () => {
    expect(scoresSummary([{ label: '0', value: 0 }, { label: '20', value: 1 }, { label: '21', value: 4 }])).toBe(
      'Entries by number of fields reported, from 20 to 21 of 21. The most common number is 21, with 4 entries.',
    );
  });
});
