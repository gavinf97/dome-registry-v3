import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DOME_FIELD_PATHS } from '../scoring/fields';
import { checkDefinition, currentDetails, DETAILS_FOLDER, loadDetails } from './definition';
import { licenceId } from './licences';
import { compareDetails, filledDetails, fullDetails } from './read';
import type { DetailsSchema, DetailType } from './types';
import { parseDetail, webAddress } from './values';

const { schema, slots } = currentDetails();
/** The first detail of each type, so the tests follow the definition. */
const one = (type: DetailType) => slots.find((s) => s.type === type)!;
const parse = (type: DetailType, raw: unknown) => parseDetail(one(type).path, one(type).key, raw);
const clone = (): DetailsSchema => structuredClone(schema);

describe('definition', () => {
  it('is the current version and covers the 21 answers', () => {
    expect(DETAILS_FOLDER).toMatch(/\/schema\/details$/);
    expect(join('/app/registry-ws/dist/details', '../../../schema/details')).toBe(
      '/app/schema/details',
    );
    expect(schema.groups.map((g) => g.path).sort()).toEqual([...DOME_FIELD_PATHS].sort());
    expect(new Set(slots.map((s) => s.id)).size).toBe(slots.length);
  });

  const faults: [string, (s: DetailsSchema) => void][] = [
    ['an unknown path', (s) => (s.groups[0]!.path = 'dataset/other')],
    ['a path twice', (s) => (s.groups[1]!.path = s.groups[0]!.path)],
    ['a key twice', (s) => (s.groups[0]!.details[1]!.key = s.groups[0]!.details[0]!.key)],
    ['the key constructor', (s) => (s.groups[0]!.details[0]!.key = 'constructor')],
    ['the key __proto__', (s) => (s.groups[0]!.details[0]!.key = '__proto__')],
    ['a key with a mark', (s) => (s.groups[0]!.details[0]!.key = 'a.b')],
    ['an unknown type', (s) => (s.groups[0]!.details[0]!.type = 'html' as never)],
    ['a missing limit', (s) => delete (s.types.text as Partial<{ maxLength: number }>).maxLength],
    ['another scheme', (s) => s.types.url_list.schemes.push('javascript')],
    ['three words', (s) => s.types.yes_no.values.pop()],
    ['no types', (s) => delete (s as Partial<DetailsSchema>).types],
  ];
  it.each(faults)('is refused with %s', (_, change) => {
    const broken = clone();
    change(broken);
    expect(() => checkDefinition(broken)).toThrow('schema/details');
  });

  const folder = (current: string, version: string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'details-'));
    writeFileSync(join(dir, 'CURRENT'), `${current}\n`);
    mkdirSync(join(dir, 'v9.9.9'));
    writeFileSync(join(dir, 'v9.9.9', 'details.json'), JSON.stringify({ ...schema, version }));
    return dir;
  };
  it('follows CURRENT, which must name a version folder', () => {
    expect(loadDetails(folder('v9.9.9', '9.9.9')).schema.version).toBe('9.9.9');
    expect(() => loadDetails(folder('v9.9.9', '9.9.8'))).toThrow('version');
    expect(() => loadDetails(folder('../v9.9.9', '9.9.9'))).toThrow('CURRENT');
  });
});

describe('values', () => {
  const ok: [DetailType, unknown, unknown][] = [
    ['yes_no', 'yes', 'yes'],
    ['yes_no', 'no', 'no'],
    ['yes_no', 'not_reported', 'not_reported'],
    ['yes_no', 'not_applicable', 'not_applicable'],
    ['integer', 0, 0],
    ['integer', -0, 0],
    ['integer', schema.types.integer.maximum, schema.types.integer.maximum],
    ['text', ' a\u0000b\r\nc ', 'ab\nc'],
    ['text', 'x'.repeat(schema.types.text.maxLength), 'x'.repeat(schema.types.text.maxLength)],
    ['text_list', [' a ', '', 'b', 'a', 'c\n d'], ['a', 'b', 'c d']],
    ['url_list', [' https://example.org/a b'.replace(' b', '')], ['https://example.org/a']],
    [
      'url_list',
      ['HTTPS://Example.org', 'https://example.org/', 'http://example.org/@x'],
      ['https://example.org/', 'http://example.org/@x'],
    ],
    [
      'licence_list',
      ['cc-by-4.0', 'CC-BY-4.0', 'mit', 'X11-swapped'],
      ['CC-BY-4.0', 'MIT', 'X11-swapped'],
    ],
  ];
  it.each(ok)('%s accepts %j', (type, raw, value) => {
    expect(parse(type, raw)).toEqual({ value });
    if (value !== null) expect(parse(type, value)).toEqual({ value });
  });

  const cleared: [DetailType, unknown][] = [
    ...(['yes_no', 'integer', 'text', 'text_list', 'url_list', 'licence_list'] as const).map(
      (t): [DetailType, unknown] => [t, null],
    ),
    ['yes_no', ''],
    ['text', ' \n '],
    ['text_list', []],
    ['text_list', ['', ' \u0007 ']],
    ['url_list', [' ']],
    ['licence_list', []],
  ];
  it.each(cleared)('%s is cleared by %j', (type, raw) => {
    expect(parse(type, raw)).toEqual({ value: null });
  });

  const { text, text_list: list, url_list: urls, licence_list: licences } = schema.types;
  const bad: [DetailType, unknown][] = [
    ['yes_no', 'Yes'],
    ['yes_no', 'maybe'],
    ['yes_no', true],
    ['yes_no', ['yes']],
    ['yes_no', 'constructor'],
    ['integer', '5'],
    ['integer', 1.5],
    ['integer', -1],
    ['integer', schema.types.integer.maximum + 1],
    ['integer', Number.NaN],
    ['integer', Infinity],
    ['integer', [5]],
    ['text', 5],
    ['text', ['a']],
    ['text', { $ne: '' }],
    ['text', 'x'.repeat(text.maxLength + 1)],
    ['text', undefined],
    ['text_list', 'a'],
    ['text_list', { 0: 'a', length: 1 }],
    ['text_list', ['a', 1]],
    ['text_list', [['a']]],
    ['text_list', ['x'.repeat(list.maxLength + 1)]],
    ['text_list', ['x'.repeat(1_000_000)]],
    ['text_list', Array.from({ length: list.maxItems + 1 }, (_, i) => `i${i}`)],
    ['text_list', Array<string>(501).fill('')],
    ['url_list', ['example.org']],
    ['url_list', ['ftp://example.org/']],
    ['url_list', ['javascript:alert(1)']],
    ['url_list', ['JaVaScRiPt://example.org/%0aalert(1)']],
    ['url_list', ['data:text/html,x']],
    ['url_list', ['//example.org/']],
    ['url_list', ['https:example.org']],
    ['url_list', ['https:///example.org']],
    ['url_list', [`https://${'user:pass'}@example.org/`]],
    ['url_list', ['https://user@example.org/']],
    ['url_list', ['https://@example.org/']],
    ['url_list', ['https:\\\\example.org']],
    ['url_list', ['https://exam\u0000ple.org/']],
    ['url_list', ['https://example.org/\tx']],
    ['url_list', ['https://example.org/‮gpj.exe']],
    ['url_list', ['https://example.org/a b']],
    ['url_list', ['https://localhost/']],
    ['url_list', ['https://']],
    ['url_list', [`https://example.org/${'x'.repeat(urls.maxLength)}`]],
    ['url_list', [`https://example.org/${'é'.repeat(urls.maxLength / 2)}`]],
    ['url_list', [`https://example.org/ok`, 'nonsense']],
    ['licence_list', ['CC BY 4.0']],
    ['licence_list', ['MIT OR Apache-2.0']],
    ['licence_list', ['<script>']],
    ['licence_list', ['-MIT']],
    ['licence_list', ['x'.repeat(licences.maxLength + 1)]],
  ];
  it.each(bad)('%s refuses %j', (type, raw) => {
    expect(parse(type, raw)).toEqual({ problem: expect.any(String) as unknown });
  });

  it.each([
    ['dataset/availability', 'nothing'],
    ['dataset/other', 'links'],
    ['dataset/availability', '__proto__'],
    ['dataset/availability', 'constructor'],
    ['dataset/availability', 'toString'],
    ['__proto__', 'links'],
    ['constructor', 'prototype'],
    ['dataset/availability#links', ''],
    ['dataset', 'availability#links'],
    ['', ''],
  ])('refuses the name %s and %s', (path, key) => {
    for (const raw of ['x', null, { polluted: true }])
      expect(parseDetail(path, key, raw)).toEqual({
        problem: 'There is no detail with this name.',
      });
  });

  it('reads web addresses and licences', () => {
    expect(webAddress('https://example.org', ['http'])).toBeNull();
    expect(webAddress('https://bücher.example.org/', ['https'])).toBe(
      'https://xn--bcher-kva.example.org/',
    );
    expect(licenceId('APACHE-2.0')).toBe('Apache-2.0');
    expect(licenceId('GPL-2.0+')).toBe('GPL-2.0+');
  });
});

describe('reading stored details', () => {
  const link = { links: ['https://example.org/'] };

  it.each([undefined, null, 'x', 5, [], {}, { 'dataset/availability': 'x' }])(
    'reads %j as empty',
    (stored) => expect(fullDetails(stored)).toEqual({}),
  );

  it('keeps what fits the definition and drops the rest', () => {
    const stored = JSON.parse(
      '{"dataset/availability":{"links":["https://example.org/"],"isPublic":"maybe","x":1,"__proto__":{"polluted":1}},' +
        '"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"other/path":{"links":[]}}',
    ) as object;
    const read = fullDetails(stored);
    expect(read).toEqual({ 'dataset/availability': link });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(read)).toEqual(['dataset/availability']);
  });

  it('does not read inherited values', () => {
    const inherited = Object.create({ 'dataset/availability': link }) as object;
    expect(fullDetails(inherited)).toEqual({});
  });

  it('does not show a link that was changed by hand', () => {
    const stored = { 'dataset/availability': { links: ['javascript:alert(1)'] } };
    expect(fullDetails(stored)).toEqual({});
  });

  it('lists and compares filled details in display order', () => {
    const before = { 'model/output': { target: 'a' }, 'dataset/availability': link };
    const after = { 'dataset/availability': { ...link, isPublic: 'not_applicable' } };
    expect(filledDetails(after).map((f) => f.slot.id)).toEqual([
      'dataset/availability#isPublic',
      'dataset/availability#links',
    ]);
    const rows = compareDetails(before, after);
    expect(rows.map((r) => [r.path, r.before, r.after, r.changed])).toEqual([
      ['dataset/availability#isPublic', '', 'Not applicable', true],
      ['dataset/availability#links', 'https://example.org/', 'https://example.org/', false],
      ['model/output#target', 'a', '', true],
    ]);
    expect(compareDetails(undefined, undefined)).toEqual([]);
  });

  it('shows numbers and lists as text', () => {
    const after = {
      'optimization/features': { count: 0 },
      'evaluation/measure': { metrics: ['MCC', 'AUC'] },
    };
    expect(compareDetails({}, after).map((r) => r.after)).toEqual(['0', 'MCC\nAUC']);
  });
});
