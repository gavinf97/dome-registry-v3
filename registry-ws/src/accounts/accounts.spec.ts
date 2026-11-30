import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ClaimDto, CreateTokenDto, UpdateAccountDto } from './dto';
import { ConfirmationLimit } from './mail-limit';
import { isOrcid } from './orcid';
import { cleanName, escapeRegex } from './text';

describe('ORCID iD check', () => {
  // The iDs in ORCID's own documentation.
  it.each(['0000-0002-1825-0097', '0000-0001-5109-3700', '0000-0002-1694-233X'])('%s', (id) =>
    expect(isOrcid(id)).toBe(true),
  );
  it.each([
    '0000-0002-1825-0098',
    '0000-0002-1694-233x',
    'https://orcid.org/0000-0002-1825-0097',
    '0000000218250097',
    '',
    undefined,
    { $ne: null },
  ])('refuses %p', (id) => expect(isOrcid(id)).toBe(false));
});

describe('names', () => {
  it('removes line breaks, control and direction characters', () => {
    expect(cleanName('  Ada\r\n‮Example\u0000 ')).toBe('Ada Example');
    expect(cleanName('​‮')).toBe('');
    expect(cleanName('x'.repeat(500))).toHaveLength(120);
  });

  it('escapes every character with a meaning in a pattern', () => {
    const text = '.*+?^${}()|[]\\/-a';
    expect(new RegExp(`^${escapeRegex(text)}$`).test(text)).toBe(true);
  });
});

describe('request bodies', () => {
  const problems = (type: new () => object, body: object) =>
    validateSync(plainToInstance(type, body), { whitelist: true, forbidNonWhitelisted: true });

  it.each([
    {},
    { name: 'Ada Example' },
    { showName: false, alerts: 'daily' },
    { email: 'ada@example.org' },
    { email: '' },
  ])('accepts the account change %p', (body) =>
    expect(problems(UpdateAccountDto, body)).toEqual([]),
  );

  it.each([
    { name: '' },
    { name: null },
    { name: ' ​ ' },
    { name: 'x'.repeat(2000) },
    { email: null },
    { email: 'not an address' },
    { email: `${'a'.repeat(250)}@example.org` },
    { email: { $ne: null } },
    { showName: 'yes' },
    { alerts: 'hourly' },
    { isAdmin: true },
    { suspended: false },
    { orcid: '0000-0002-1825-0097' },
    { identities: [] },
    { emailConfirmedAt: '2026-01-01' },
  ])('refuses the account change %p', (body) =>
    expect(problems(UpdateAccountDto, body)).not.toEqual([]),
  );

  it.each([0, 91, 1.5, '30', null])('refuses a token for %p days', (days) =>
    expect(problems(CreateTokenDto, { name: 'skill', days })).not.toEqual([]),
  );

  it('limits claims', () => {
    expect(problems(ClaimDto, { ids: ['abc'] })).toEqual([]);
    expect(problems(ClaimDto, { ids: [] })).not.toEqual([]);
    expect(problems(ClaimDto, { ids: [{ $ne: null }] })).not.toEqual([]);
    expect(problems(ClaimDto, { ids: Array.from({ length: 101 }, String) })).not.toEqual([]);
  });
});

describe('confirmation email limit', () => {
  it('spaces messages out and stops at a daily number', () => {
    const limit = new ConfirmationLimit();
    const at = (minute: number) => 1e12 + minute * 60_000;
    expect(limit.allow('a', 'x@example.org', at(0))).toBe(true);
    expect(limit.allow('a', 'x@example.org', at(0.5))).toBe(false);
    for (let i = 2; i <= 5; i++) expect(limit.allow('a', 'x@example.org', at(i))).toBe(true);
    expect(limit.allow('b', 'X@example.org', at(10))).toBe(false);
    for (let i = 0; i < 5; i++) expect(limit.allow('a', `${i}@example.org`, at(20 + i))).toBe(true);
    expect(limit.allow('a', 'new@example.org', at(40))).toBe(false);
    expect(limit.allow('a', 'x@example.org', at(60 * 25))).toBe(true);
  });
});
