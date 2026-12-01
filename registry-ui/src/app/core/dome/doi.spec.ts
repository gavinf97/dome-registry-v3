import { doiAddress } from './doi';

describe('the address of a DOI', () => {
  it.each([
    ['10.5555/example.1', 'https://doi.org/10.5555/example.1'],
    ['https://doi.org/10.5555/example.1', 'https://doi.org/10.5555/example.1'],
    ['doi: 10.5555/example.1.', 'https://doi.org/10.5555/example.1'],
    ['[10.5555/example.1](https://doi.org/10.5555/example.1)', 'https://doi.org/10.5555/example.1'],
  ])('of %s', (stored, address) => expect(doiAddress(stored)).toBe(address));

  it.each(['', 'DOI pending', 'not available', 'javascript:alert(1)', '10.5555/a b'])('does not exist for "%s"', (stored) =>
    expect(doiAddress(stored)).toBe(''),
  );
});
