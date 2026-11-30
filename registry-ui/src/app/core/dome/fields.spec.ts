import schema from '../../../../../schema/vendor/v1.0.0/dome-registry-schema.json';
import { DOME_FIELDS, DOME_SECTIONS, fieldByPath, pathLabel } from './fields';

interface Section {
  properties: Record<string, { type: string; description: string }>;
}
const properties = schema.properties as unknown as Record<string, Section>;

describe('the 21 DOME fields', () => {
  it('match schema v1.0.0 key for key and code for code', () => {
    const fromSchema = DOME_SECTIONS.flatMap((s) =>
      Object.entries(properties[s.key].properties)
        .filter(([, value]) => value.type === 'string')
        .map(([key, value]) => `${/^\[(\w\d)\]/.exec(value.description)?.[1]} ${s.key}/${key}`),
    );
    expect(DOME_FIELDS.map((f) => `${f.code} ${f.path}`)).toEqual(fromSchema);
    expect(DOME_FIELDS).toHaveLength(21);
  });

  it('keep schema spelling in keys and British spelling in labels', () => {
    const words = DOME_FIELDS.map((f) => `${f.label} ${f.question} ${f.help}`).join(' ') + DOME_SECTIONS.map((s) => s.label);
    expect(words).not.toMatch(/optimiz|regulariz/i);
    expect(fieldByPath('optimization/regularization')?.label).toBe('Regularisation');
  });

  it('are found by either way of writing a path', () => {
    expect(fieldByPath('dataset.splits')?.code).toBe('D4');
    expect(fieldByPath('/dataset/splits')?.code).toBe('D4');
    expect(pathLabel('publication/doi')).toBe('DOI');
    expect(pathLabel('changeNote')).toBe('changeNote');
  });
});
