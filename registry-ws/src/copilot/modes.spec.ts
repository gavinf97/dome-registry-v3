import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { RunCopilotDto } from './copilot.dto';
import { chosenMode, modeRequest, readModes } from './modes';

const LISTED = [
  { id: 'large', label: 'Large model', version: '1.0.0' },
  { id: 'small', label: 'Small model', version: '1.0.0' },
  { id: 'short-context', label: 'Short context', version: '1.0.0' },
  { id: 'details', label: 'Paper details', version: '1.0.0' },
];

describe('the modes in the health of the service', () => {
  it('keeps well formed modes in their order', () => {
    expect(readModes(LISTED)).toEqual(LISTED);
  });

  it('reads no list as an empty one, as an older service sends', () => {
    expect(readModes(undefined)).toEqual([]);
    expect(readModes('large')).toEqual([]);
    expect(readModes({ id: 'large' })).toEqual([]);
  });

  it('leaves out a mode of the wrong shape and keeps the rest', () => {
    const odd = [
      null,
      5,
      { id: 'Large', label: 'Upper case id', version: '1.0.0' },
      { id: 'x'.repeat(31), label: 'Long id', version: '1.0.0' },
      { id: 'no-version', label: 'No version' },
      { id: 'bad-version', label: 'Bad version', version: 'v1' },
      { id: 'blank', label: '   ', version: '1.0.0' },
      { id: 'control', label: 'Line\nbreak', version: '1.0.0' },
      { id: 'number', label: 7, version: '1.0.0' },
      { id: 'large', label: 'Large model', version: '1.0.0' },
      { id: 'large', label: 'Second large', version: '2.0.0' },
    ];
    expect(readModes(odd)).toEqual([{ id: 'large', label: 'Large model', version: '1.0.0' }]);
  });

  it('caps the label and the number of modes', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({
      id: `mode-${i}`,
      label: ` ${'w'.repeat(100)} `,
      version: '1.2.3-rc.1',
    }));
    const read = readModes(many);
    expect(read).toHaveLength(10);
    expect(read[0]!.label).toHaveLength(60);
    expect(read[0]!.version).toBe('1.2.3-rc.1');
  });
});

describe('the mode a run asks for', () => {
  it('reads the name, or the old number', () => {
    expect(chosenMode('large')).toBe('large');
    expect(chosenMode('short-context')).toBe('short-context');
    expect(chosenMode(undefined, '1')).toBe('small');
    expect(chosenMode(undefined, '2')).toBe('large');
    expect(chosenMode()).toBeUndefined();
  });

  it('takes both when they agree, and refuses them when they do not', () => {
    expect(chosenMode('small', '1')).toBe('small');
    expect(chosenMode('large', '1')).toBeNull();
    expect(chosenMode('short-context', '2')).toBeNull();
  });
});

describe('what the service is sent for a mode', () => {
  it('sends the name to a service that lists it', () => {
    expect(modeRequest('small', readModes(LISTED))).toEqual({ mode: 'small' });
    expect(modeRequest('short-context', readModes(LISTED))).toEqual({ mode: 'short-context' });
  });

  it('refuses a mode that the service does not list', () => {
    expect(modeRequest('short-context', readModes(LISTED.slice(0, 2)))).toBeNull();
  });

  it('sends the old number to a service that lists no modes', () => {
    expect(modeRequest('small', [])).toEqual({ pipeline: '1' });
    expect(modeRequest('large', [])).toEqual({ pipeline: '2' });
    expect(modeRequest('short-context', [])).toBeNull();
  });
});

describe('the mode in the form of a run', () => {
  const errors = (fields: Record<string, string>) =>
    validateSync(
      plainToInstance(RunCopilotDto, {
        entryId: 'mine',
        choice: 'own',
        consentVersion: '2026-12-17.1',
        ...fields,
      }),
    ).map((e) => e.property);

  it.each(['large', 'small', 'short-context'])('takes %s', (mode) => {
    expect(errors({ mode })).toEqual([]);
  });

  it('still takes the old numbers', () => {
    expect(errors({ pipeline: '1' })).toEqual([]);
    expect(errors({ pipeline: '2' })).toEqual([]);
  });

  it.each([['details'], ['Large'], ['2'], ['large '], ['x'.repeat(500)]])(
    'refuses the mode %s',
    (mode) => {
      expect(errors({ mode })).toEqual(['mode']);
    },
  );

  it('refuses an old number that never had a name for own models', () => {
    expect(errors({ pipeline: '3' })).toEqual(['pipeline']);
  });
});
