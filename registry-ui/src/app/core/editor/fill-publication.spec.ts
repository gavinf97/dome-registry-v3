import { FoundPublication, Publication, Resolved } from '../api/types';
import { planFill, sameTitle } from './fill-publication';

const TITLE = 'Sorting invented marbles with a random forest';
const found = (over: Partial<Record<FoundPublication['field'], string>> = {}): FoundPublication[] =>
  Object.entries({ title: TITLE, authors: 'Ada Example, Bo Sample', year: '2024', doi: '10.5555/x', ...over })
    .filter(([, value]) => value)
    .map(([field, value]) => ({ field, value, page: 1 }) as FoundPublication);
const record = (title: string): Resolved =>
  ({ publication: { title, authors: 'Example A, Sample B', year: '2023', doi: '10.5555/x', pmid: '123', pmcid: '' } }) as unknown as Resolved;
const none = async () => null;
const empty = {} as Partial<Publication>;

describe('publication details from the paper', () => {
  it('uses the record when its title fits', async () => {
    const plan = await planFill(found(), empty, async () => record(`${TITLE}.`));
    expect(plan).toEqual({ fill: { title: `${TITLE}.`, authors: 'Example A, Sample B', year: '2023', doi: '10.5555/x', pmid: '123' }, unsure: null });
  });

  it('does not add an identifier of another paper, or one that is not found', async () => {
    const other = await planFill(found(), empty, async () => record('A survey of kilns and their fuels in Europe'));
    expect(other.fill).toEqual({ title: TITLE, authors: 'Ada Example, Bo Sample', year: '2024' });
    expect(other.unsure).toEqual({ field: 'doi', value: '10.5555/x' });
    expect((await planFill(found(), empty, none)).fill.doi).toBeUndefined();
    expect((await planFill(found({ title: '' }), empty, async () => record(TITLE))).fill.doi).toBeUndefined();
  });

  it('never replaces what a person wrote', async () => {
    const now = { title: 'My own title of this work', year: '2020' } as Publication;
    expect((await planFill(found(), now, async () => record(TITLE))).fill).toEqual({ authors: 'Ada Example, Bo Sample' });
    let asked = 0;
    const plan = await planFill(found(), { doi: '10.1/mine' } as Publication, async () => (asked++, record(TITLE)));
    expect(plan.fill.doi).toBeUndefined();
    expect(plan.unsure).toBeNull();
    expect(asked).toBe(0);
  });

  it('leaves everything empty when nothing was printed', async () => {
    expect(await planFill([], empty, async () => record(TITLE))).toEqual({ fill: {}, unsure: null });
  });

  it('compares titles', () => {
    expect(sameTitle(`${TITLE}`, `SORTING invented <i>marbles</i> with a Random-Forest!`)).toBe(true);
    expect(sameTitle('A deep model', 'A deep model for cats')).toBe(false);
    expect(sameTitle('', '')).toBe(false);
    expect(sameTitle('Predicting protein binding sites from sequence', 'Predicting protein folding rates from sequence')).toBe(false);
  });
});
