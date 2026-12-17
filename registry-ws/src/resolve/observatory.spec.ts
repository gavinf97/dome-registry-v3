import { HttpClient, UpstreamUnavailable } from './http-client';
import { Observatory } from './observatory';

const ID = '45f3bbfd-85fe-5c16-a2d7-ffd7a7787987';
const DOI = '10.1017/s1368980021004262';
const record = (over: object = {}) => ({
  _id: ID,
  identifiers: { doi: DOI.toUpperCase(), pmid: '34620263', pmcid: 'PMC8883776' },
  content_filters: {
    domain_tier1: 'Medicine',
    domain_tier2: ['Nutritional science', 'Nutritional science', 7],
    domain_tier3: null,
    learning_paradigm: ['supervised'],
    model_family: ['ensemble learning'],
    model_type: ['XGBoost'],
    model_use: ['trained in this study'],
  },
  llm_classification: { classification: 'positive' },
  ...over,
});

function setUp(...answers: (object | null)[]) {
  const calls: URL[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    calls.push(new URL(input instanceof Request ? input.url : input));
    const a = answers.shift();
    return a ? Promise.resolve(Response.json(a)) : Promise.reject(new TypeError('network'));
  });
  return { calls, observatory: new Observatory(new HttpClient()) };
}

describe('DOME Observatory', () => {
  afterEach(() => jest.restoreAllMocks());

  it('gives the classification and the domain, and asks once a day', async () => {
    const { calls, observatory } = setUp({ items: [record()] }, { items: [record()] });
    const paper = await observatory.find({ doi: DOI }, 0);
    expect(paper).toEqual({
      url: `https://observatory.dome-ml.org/record/${ID}`,
      classification: 'positive',
      domain: 'Medicine',
      fields: ['Nutritional science'],
      topics: [],
      learning: ['supervised'],
      modelFamilies: ['ensemble learning'],
      modelTypes: ['XGBoost'],
      modelUse: ['trained in this study'],
    });
    await observatory.find({ doi: DOI }, 1000);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.href).toContain('https://observatory.dome-ml.org/api/records?');
    expect(calls[0]?.searchParams.get('q')).toBe(DOI);
    await observatory.find({ doi: DOI }, 25 * 60 * 60_000);
    expect(calls).toHaveLength(2);
  });

  it('refuses another paper, an id that is not one, and no identifier', async () => {
    const { calls, observatory } = setUp(
      { items: [record({ identifiers: { doi: '10.1000/other' } })] },
      { items: [record({ _id: '../admin' })] },
      { items: [] },
    );
    expect(await observatory.find({ doi: DOI })).toBeNull();
    expect(await observatory.find({ pmid: '34620263' })).toBeNull();
    expect(await observatory.find({ pmcid: 'PMC8883776' })).toBeNull();
    expect(await observatory.find({})).toBeNull();
    expect(calls).toHaveLength(3);
  });

  it('says when it did not answer, and asks again the next time', async () => {
    const { observatory } = setUp(null, null, { items: [record()] });
    await expect(observatory.find({ doi: DOI })).rejects.toBeInstanceOf(UpstreamUnavailable);
    expect(await observatory.find({ doi: DOI })).not.toBeNull();
  });
});
