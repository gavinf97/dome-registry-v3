import { Block, Inline, inline, parseMarkdown, plainDoi, plainLine } from './markdown';

const words = (list: Inline[]): string =>
  list.map((n) => (n.kind === 'br' ? '\n' : (n.text ?? words(n.children ?? [])))).join('');
const shape = (blocks: Block[]): unknown =>
  blocks.map((b) =>
    b.kind === 'list'
      ? b.items.map((i) => (i.blocks.length ? [words(i.inline), shape(i.blocks)] : words(i.inline)))
      : b.kind === 'table'
        ? [b.head.map(words), ...b.rows.map((r) => r.map(words))]
        : b.kind === 'code' ? { code: b.text } : b.kind === 'rule' ? '---' : b.kind === 'quote' ? { quote: shape(b.blocks) } : words(b.inline),
  );

describe('Markdown in answers', () => {
  it('reads the lists of Registry v1, with their levels', () => {
    const text = '* **Data Source Name**:\n  * Physical measures: Not enough information is available.\n\n* **Total Data Points**:\n  * N=259\n    * Deeper\n\n* **Previous Use**:\n  * No.';
    expect(shape(parseMarkdown(text))).toEqual([
      [
        ['Data Source Name:', [['Physical measures: Not enough information is available.']]],
        ['Total Data Points:', [[['N=259', [['Deeper']]]]]],
        ['Previous Use:', [['No.']]],
      ],
    ]);
    const list = parseMarkdown(text)[0] as Extract<Block, { kind: 'list' }>;
    expect(list.items[0].inline[0].kind).toBe('strong');
  });

  it('reads bullets of other kinds, numbers and tabs', () => {
    expect(shape(parseMarkdown('Sets:\n\n\t•\tTraining: 70\n\n\t•\tTest: 16'))).toEqual(['Sets:', ['Training: 70', 'Test: 16']]);
    const list = parseMarkdown('3. Three\n4. Four')[0];
    expect(list).toMatchObject({ kind: 'list', ordered: true, start: 3 });
  });

  it('keeps lines that are not Markdown', () => {
    expect(shape(parseMarkdown('First line\nsecond line\n\nNew part'))).toEqual(['First line\nsecond line', 'New part']);
    expect(shape(parseMarkdown('A - b and 5 * 3 and -4 to 2'))).toEqual(['A - b and 5 * 3 and -4 to 2']);
    expect(shape(parseMarkdown('**Bold** starts a line'))).toEqual(['Bold starts a line']);
  });

  it('goes on with a list item over lines', () => {
    expect(shape(parseMarkdown('* One\n  goes on\n* Two\n\nAfter'))).toEqual([['One\ngoes on', 'Two'], 'After']);
  });

  it('reads headings, rules, code, quotes and tables', () => {
    expect(shape(parseMarkdown('### Techniques:\n---\n```\na * b\n```\n> said\n\n| A | B |\n|---|:-:|\n| 1 | **2** |'))).toEqual([
      'Techniques:', '---', { code: 'a * b' }, { quote: ['said'] }, [['A', 'B'], ['1', '2']],
    ]);
    expect(shape(parseMarkdown('a | b without a table'))).toEqual(['a | b without a table']);
  });

  it('mends breaks that were stored as characters', () => {
    expect(shape(parseMarkdown('Griding ~1-2 days\\nTraining ~ 3 hours<br>End'))).toEqual(['Griding ~1-2 days\nTraining ~ 3 hours\nEnd']);
    expect(words(inline('$\\nabla x$'))).toContain('nabla');
  });

  it('reads emphasis, code, sub and superscript, escapes and entities', () => {
    const kinds = (text: string) => inline(text).map((n) => n.kind);
    expect(kinds('a **b** *c* `d` _e_ x<sup>2</sup>')).toEqual(['text', 'strong', 'text', 'em', 'text', 'code', 'text', 'em', 'text', 'sup']);
    expect(words(inline('snake_case_name and 2*3*4 and a\\_b &lt; 5 &amp; p<0.05'))).toBe('snake_case_name and 2*3*4 and a_b < 5 & p<0.05');
    expect(words(inline('**never closed and done'))).toBe('never closed and done');
    expect(words(inline('$10^{-3} \\leq \\alpha \\times 2$ and $5 to $6'))).toBe('10⁻³ ≤ α × 2 and $5 to $6');
  });

  it('labels a line the way DOME Copilot writes it', () => {
    const p = parseMarkdown('Split Counts: Train: 3000\nhttps://a.org/x: y')[0] as { inline: Inline[] };
    expect(p.inline[0]).toMatchObject({ kind: 'strong' });
    expect(p.inline.filter((n) => n.kind === 'strong')).toHaveLength(1);
  });

  it('makes links of web addresses only', () => {
    const links = (text: string) => inline(text).filter((n) => n.kind === 'link').map((n) => n.href);
    expect(links('[a](https://a.org/x_(y)) https://b.org/q. `https://c.org` <https://d.org>')).toEqual(['https://a.org/x_(y)', 'https://b.org/q', 'https://c.org', 'https://d.org']);
    for (const bad of ['[a](javascript:alert(1))', '[a](data:text/html,x)', '[a]( vbscript:x)', '<javascript:alert(1)>', '[a](//evil.org)']) expect(links(bad)).toEqual([]);
  });

  it('never makes an element of other HTML', () => {
    const text = '<script>alert(1)</script><img src=x onerror=alert(1)><b onclick=x>b</b>';
    expect(words(inline(text))).toBe(text);
    expect(inline(text).every((n) => n.kind === 'text')).toBe(true);
  });

  it('marks the set phrase for nothing found', () => {
    expect(inline('CIs: Not enough information is available.').map((n) => n.kind)).toEqual(['text', 'nothing']);
  });

  it('stays quick with hostile text', () => {
    const start = performance.now();
    for (const text of ['*'.repeat(20_000), '**a '.repeat(8_000), '['.repeat(20_000), '> '.repeat(10_000), '* '.repeat(10_000), '_a '.repeat(10_000), '`'.repeat(20_000), '$^'.repeat(10_000), Array.from({ length: 3_000 }, (_, i) => `${' '.repeat(i % 60)}* x`).join('\n')]) parseMarkdown(text);
    expect(performance.now() - start).toBeLessThan(4000);
  });

  it('finds the DOI', () => {
    expect(plainDoi('[https://doi.org/10.1/a](https://doi.org/10.1/a)')).toContain('doi.org');
    expect(plainDoi('[https://doi.org/10.64898/2026.05.12](https://doi.org/10.64898/2026.05.12)')).toBe('10.64898/2026.05.12');
    expect(plainDoi('10.1111/1753-0407.13460')).toBe('10.1111/1753-0407.13460');
    expect(plainDoi('none')).toBe('none');
  });

  it('cleans a title or a list of authors', () => {
    expect(plainLine('Santiago S<sup>1</sup>, Robert F<sup>1,2</sup> and <i>E. coli</i> &amp; x')).toBe('Santiago S, Robert F and E. coli & x');
    expect(plainLine('p < 0.05 > 0')).toBe('p < 0.05 > 0');
  });
});
