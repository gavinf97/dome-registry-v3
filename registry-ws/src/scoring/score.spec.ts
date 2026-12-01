import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOME_FIELDS, DOME_FIELD_PATHS, DOME_SECTIONS, emptyContent } from './fields';
import { computeScore, isReported, SCORE_MAX } from './score';

const schema = JSON.parse(
  readFileSync(join(__dirname, '../../../schema/vendor/v1.0.0/dome-registry-schema.json'), 'utf8'),
) as { properties: Record<string, { properties: Record<string, unknown> }> };

describe('fields', () => {
  it('match the vendored schema exactly', () => {
    for (const s of DOME_SECTIONS) {
      const inSchema = Object.keys(schema.properties[s]!.properties).filter(
        (k) => k !== 'done' && k !== 'skip',
      );
      expect([...DOME_FIELDS[s]].sort()).toEqual(inSchema.sort());
    }
    expect(DOME_FIELD_PATHS).toHaveLength(SCORE_MAX);
  });
});

describe('a field that is filled with nothing', () => {
  const NEI = 'Not enough information is available';
  it.each([
    `* **Parameter Count (p)**: ${NEI}.\n* **Architecture Selection**: ${NEI}.`,
    `* Execution Time:\n  * ${NEI}.\n* Hardware Used:\n  * ${NEI}.`,
    `* Configuration Source: ${NEI}`,
    `* **Are the raw evaluation logs available?**\n  * ${NEI}.`,
    `* Number of Features (f): ${NEI}.\n* Training-Restricted Selection: Unclear.`,
    `* **Statistical Confidence**: [CIs: ${NEI} | p-values: ${NEI}]. The text does not provide explicit details on confidence intervals.`,
    `* Source Code Released: No.\n* Code URL/License: ${NEI}.`,
    `* **Comparison Performed**: No\n* The paper does not provide any information on the comparison.`,
    `* CIs: ${NEI}\n* p-values: No - ${NEI}`,
    'Not mentioned in text.',
    'The authors do not mention parameters numbers different from standard.',
    'No information on execution time or compute requirements.',
  ])('is missing: %p', (v) => expect(isReported(v, 'model/duration')).toBe(false));

  it.each([
    `* **Dataset Publicly Available**: Yes.\n* **Dataset URL/License**: ${NEI}.`,
    `* Source: https://code.example.org/x | License: ${NEI}.`,
    `* **Split Counts**:\n  * Train: 1102\n* **Class Distribution**: ${NEI}.`,
    `Performance Metrics:\n* Accuracy: 97.4%\n* ${NEI} for other metrics.`,
    'No data from other ML algorithms was used.',
    'No data splitting was done',
    'The data is not publicly available.',
    'No, the data are private.',
    'No. P is smaller than sample size.',
  ])('is not this: %p', (v) => expect(isReported(v, 'dataset/availability')).toBe(true));

  it('keeps a plain no for a method without a meta predictor', () => {
    const value = `* Meta-predictor: No\n* Constituent Algorithms:\n  * ${NEI}`;
    expect(isReported(value, 'optimization/meta')).toBe(true);
    expect(isReported(value, 'model/availability')).toBe(false);
  });

  it('reads an odd answer quickly', () => {
    const odd = [
      'a: '.repeat(20_000),
      'the text '.repeat(10_000),
      ' . '.repeat(20_000),
      'x'.repeat(60_000),
    ];
    const began = Date.now();
    for (const value of odd) isReported(value, 'model/output');
    expect(Date.now() - began).toBeLessThan(1500);
  });
});

describe('score', () => {
  it.each(['No', 'no.', 'Yes', '0', 'None of the samples overlapped', 'No, data are private'])(
    'counts %p as reported',
    (v) => expect(isReported(v)).toBe(true),
  );

  it.each([
    '',
    '  ',
    'N/A',
    'n.a.',
    'Not  Reported',
    'INACCESSIBLE',
    'Not enough information is available.',
    'Unknown',
  ])('counts %p as missing', (v) => expect(isReported(v)).toBe(false));

  it.each([undefined, null, 3, true, {}, ['x']])('does not throw on %p', (v) =>
    expect(isReported(v)).toBe(false),
  );

  it('is 0 when empty and 21 when full', () => {
    const content = emptyContent();
    expect(computeScore(content).total).toBe(0);
    for (const s of DOME_SECTIONS) for (const f of DOME_FIELDS[s]) content[s][f] = 'Reported.';
    expect(computeScore(content).total).toBe(SCORE_MAX);
  });

  it('ignores unknown keys and survives missing sections', () => {
    expect(computeScore({ dataset: { provenance: 'UniProt', extra: 'x', done: 4 } }).total).toBe(1);
    expect(computeScore(undefined).total).toBe(0);
  });
});
