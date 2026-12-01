import { Answer, Content } from '../api/types';
import { disclosureOf } from './disclosure';
import { DOME_FIELDS } from './fields';

const paths = DOME_FIELDS.map((f) => f.path);

function entry(answers: Answer[], extra: Record<string, Answer> = {}) {
  const content: Content = { dataset: {}, optimization: {}, model: {}, evaluation: {} };
  const provenance: Record<string, Answer> = { ...extra };
  answers.forEach((answer, i) => {
    const { section, key } = DOME_FIELDS[i];
    content[section][key] = 'Text';
    provenance[paths[i]] = answer;
  });
  return { content, provenance };
}

describe('disclosureOf', () => {
  it('counts each answer once', () => {
    const d = disclosureOf(
      entry(
        [
          { source: 'copilot', accepted: true, model: 'm1' },
          { source: 'copilot', accepted: true, edited: true, model: 'm1' },
          { source: 'agent_skill', accepted: false },
          { source: 'manual', accepted: true },
          { source: 'curator', accepted: true },
          { source: 'v1_import', accepted: true },
        ],
        { [`${paths[0]}#links`]: { source: 'copilot', accepted: true, model: 'm1' } },
      ),
    );
    expect(d).toEqual({
      accepted: 1, edited: 1, unchecked: 1, human: 2, imported: 1, drafted: 3, details: 1,
      tools: ['DOME Copilot (m1)', 'the DOME agent skill'],
    });
  });

  it('never counts an edited draft that nobody accepted as checked', () => {
    expect(disclosureOf(entry([{ source: 'copilot', accepted: false, edited: true }]))).toMatchObject({ unchecked: 1, edited: 0 });
  });

  it('never counts an answer with no record as written by a person', () => {
    const e = entry([{ source: 'manual', accepted: true }]);
    expect(disclosureOf({ ...e, provenance: {} })).toMatchObject({ human: 0, imported: 1 });
  });

  it('leaves out answers without text', () => {
    const e = entry([]);
    expect(disclosureOf({ ...e, provenance: { [paths[0]]: { source: 'manual', accepted: true } } }).human).toBe(0);
  });
});
