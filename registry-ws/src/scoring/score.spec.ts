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
