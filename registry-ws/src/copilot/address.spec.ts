import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADDRESS_SHAPE, LOCAL_NAMES, MAX_ADDRESS, parseAddress } from './address';

/** Both services read this list. registry-copilot/tests/test_address.py does the same. */
interface Cases {
  good: Record<string, string>;
  bad: string[];
}
const copilot = join(__dirname, '../../../registry-copilot');
const cases = JSON.parse(readFileSync(join(copilot, 'tests/addresses.json'), 'utf8')) as Cases;

describe('the address of a model', () => {
  it.each(Object.entries(cases.good))('reads %s', (typed, base) => {
    const host = /^https:\/\/([^/]+)/.exec(base)![1];
    expect(parseAddress(typed)).toEqual({ host, base });
    // What was read is the one written form.
    expect(parseAddress(base)).toEqual({ host, base });
  });

  it.each(cases.bad)('refuses %p', (typed) => {
    expect(parseAddress(typed)).toBeNull();
  });

  it(`refuses more than ${MAX_ADDRESS} characters`, () => {
    const base = 'https://api.example.org/';
    expect(parseAddress(base + 'a'.repeat(MAX_ADDRESS - base.length))).not.toBeNull();
    expect(parseAddress(base + 'a'.repeat(MAX_ADDRESS - base.length + 1))).toBeNull();
  });

  it('follows the same rule as registry-copilot and the proxy', () => {
    const python = readFileSync(join(copilot, 'copilot/address.py'), 'utf8');
    const shape = [...python.matchAll(/^ {4}r"(.+)"/gm)].map((m) => m[1]).join('');
    expect(`^${shape}$`).toBe(ADDRESS_SHAPE.source.replaceAll('\\/', '/'));
    const block = /LOCAL = frozenset[^]*?^\)/m.exec(python)![0];
    const names = [...block.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
    expect(new Set(names)).toEqual(LOCAL_NAMES);
    expect(python).toContain(`MAX_ADDRESS = ${MAX_ADDRESS}`);
    const squid = readFileSync(join(__dirname, '../../../docker/egress/squid-open.conf'), 'utf8');
    const refused = [...squid.matchAll(/^acl local_name dstdomain -n (.+)$/gm)]
      .flatMap((m) => m[1]!.split(' '))
      .map((name) => name.slice(1));
    expect(new Set(refused)).toEqual(LOCAL_NAMES);
  });
});
