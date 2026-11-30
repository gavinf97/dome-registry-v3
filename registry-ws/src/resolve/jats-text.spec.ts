import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jatsToText } from './jats-text';

const article = readFileSync(join(__dirname, 'fixtures/article.xml'), 'utf8');

describe('text of an article', () => {
  const text = jatsToText(article)!;

  it('keeps the title, abstract, methods, tables and back sections', () => {
    expect(text).toContain('Trees & forests ≥ 2');
    expect(text).toContain('We trained a model.');
    expect(text).toContain('We used 10 folds [1].');
    expect(text).toContain('Model\tAUC');
    expect(text).toContain('A\t0.9');
    expect(text).toContain('a < b x');
    expect(text).toContain('Code availability\nOn a public site.');
  });

  it('leaves out people, references, ids and formula source', () => {
    for (const hidden of ['Hidden', '@', '10.1234', 'Reference text', 'Thanks', 'documentclass'])
      expect(text).not.toContain(hidden);
    expect(text).toContain('[address removed]');
  });

  it('never expands or fetches an entity', () => {
    expect(text).not.toContain('passwd');
    expect(text).toMatch(/Entities: +done\./);
  });

  it('refuses text that is not an article', () => {
    expect(jatsToText('<html><body><p>Hi</p></body></html>')).toBeNull();
    expect(jatsToText('')).toBeNull();
    expect(jatsToText('<article><!-- open')).toBeNull();
    expect(jatsToText('<article>' + '<sec>'.repeat(1000))).toBeNull();
  });

  it('stops at the size limit', () => {
    const long = `<article><body><p>${'word '.repeat(10_000)}</p></body></article>`;
    expect(jatsToText(long, 100)!.length).toBeLessThanOrEqual(100);
  });

  it('takes time in step with the input', () => {
    const started = Date.now();
    jatsToText(`<article>${'<p>a</p>'.repeat(200_000)}</article>`);
    jatsToText(`<article>${'&amp;'.repeat(200_000)}</article>`);
    jatsToText(`<article><p>${'a.'.repeat(300_000)}</p></article>`);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
