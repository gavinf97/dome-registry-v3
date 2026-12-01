import { axisEnd, percent, sectionShares } from './shares';

describe('shares', () => {
  it('never rounds a share to none or all', () => {
    expect([0, 1, 0.9996, 0.0004, 0.997, 0.034, 0.04, 0.5, 0.129].map(percent)).toEqual([
      '0%', '100%', 'over 99.9%', 'under 0.1%', '99.7%', '3.4%', '4.0%', '50%', '13%',
    ]);
  });

  it('ends an axis on a round number that holds the largest value', () => {
    expect([0, 0.013, 0.05, 0.31, 0.9].map(axisEnd)).toEqual([0.01, 0.02, 0.05, 0.4, 1]);
  });

  it('puts the sections in the order of DOME and leaves unknown fields out', () => {
    const rows = sectionShares([
      { section: 'model', meanDone: 1, fields: [{ field: 'output', reportedShare: 0.75 }, { field: 'nothing', reportedShare: 1 }] },
      { section: 'dataset', meanDone: 1, fields: [] },
    ]);
    expect(rows.map((r) => r.section.letter)).toEqual(['D', 'M']);
    expect(rows[1].fields).toEqual([{ path: 'model/output', code: 'M3', label: 'Output', reported: 0.75, left: 0.25 }]);
  });
});
