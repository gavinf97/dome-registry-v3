import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PAGES, url } from './pages';

for (const width of [320, 768, 1440]) {
  test.describe(`at ${width} wide`, () => {
    test.use({ viewport: { width, height: 900 } });
    for (const page of PAGES) {
      test(page.name, async ({ page: tab }) => {
        const errors: string[] = [];
        const outside: string[] = [];
        tab.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
        tab.on('pageerror', (e) => errors.push(e.message));
        tab.on('request', (r) => {
          if (!r.url().startsWith('http://127.0.0.1:4311') && !r.url().startsWith('data:')) outside.push(r.url());
        });

        await tab.goto(url(page.path, page.as));
        await expect(tab.locator('h1')).toHaveCount(1);
        await tab.waitForLoadState('networkidle');

        const result = await new AxeBuilder({ page: tab })
          // The wordmark is a logo, as on the other DOME sites. WCAG 1.4.3 leaves logos out.
          .exclude('.wordmark')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
          .analyze();
        const found = result.violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(' | ')}`);
        expect(found).toEqual([]);

        const overflow = await tab.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        expect(await tab.title()).toContain('DOME Registry');
        expect(errors).toEqual([]);
        expect(outside).toEqual([]);
      });
    }
  });
}
