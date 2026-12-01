import { doiUrl } from './doi';

describe('doiUrl', () => {
  it.each([
    ['10.1000/example.1', '10.1000/example.1'],
    [' https://doi.org/10.1000/example.1 ', '10.1000/example.1'],
    ['http://dx.doi.org/10.1000/Example', '10.1000/Example'],
    ['doi.org/10.1000/x', '10.1000/x'],
    ['doi: 10.1000/x', '10.1000/x'],
    ['DOI:https://doi.org/10.1000/x.', '10.1000/x'],
    ['[10.1000/x](https://doi.org/10.1000/x)', '10.1000/x'],
    ['[https://doi.org/10.1000/x](https://example.org/paper)', '10.1000/x'],
    ['[the paper](https://doi.org/10.1002/(SICI)1097-0258(1)8:3)', '10.1002/(SICI)1097-0258(1)8:3'],
    ['<https://doi.org/10.1000/x>', '10.1000/x'],
    ['10.1000/a?b#c', '10.1000/a%3Fb%23c'],
  ])('reads %j', (stored, doi) => {
    expect(doiUrl(stored)).toBe(`https://doi.org/${doi}`);
  });

  it.each([
    '',
    'Under review',
    '10.1000',
    '10.10/x',
    'https://example.org/10.1000/x',
    'javascript:alert(1)',
    '[x](javascript:10.1000/x)',
    '10.1000/a 10.1000/b',
    '10.1000/"><script>',
  ])('gives no address for %j', (stored) => {
    expect(doiUrl(stored)).toBeUndefined();
  });

  it('survives half a character', () => {
    expect(doiUrl('10.1000/\ud800')).toBeUndefined();
  });
});
