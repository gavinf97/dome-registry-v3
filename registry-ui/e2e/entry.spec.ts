import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('an entry page', () => {
  test('has a navigation that follows the reader and reaches each field', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/browse');
    await page.locator('app-entry-list a').first().click();
    const nav = page.getByRole('navigation', { name: 'Parts of this entry' });
    await expect(nav.getByRole('link', { name: /Data source/ })).toBeVisible();
    await nav.getByRole('link', { name: /Evaluation/ }).first().click();
    await expect(page.locator('#evaluation')).toBeInViewport();
    await expect(nav.getByRole('link', { name: /Confidence/ })).toBeVisible();
    await nav.getByRole('link', { name: /Confidence/ }).click();
    await expect(page.locator('#evaluation-confidence')).toBeInViewport();
    await expect(page.locator('.field-card')).toHaveCount(21);
  });

  test('opens at the field that a link names', async ({ page }) => {
    await page.goto('/browse');
    const href = await page.locator('app-entry-list a').first().getAttribute('href');
    await page.goto(`${href}#model-duration`);
    await expect(page.locator('#model-duration')).toBeInViewport();
  });

  test('explains a field on hover, on focus and on press, and Escape closes it', async ({ page }) => {
    await page.goto('/browse');
    await page.locator('app-entry-list a').first().click();
    const tip = page.getByRole('button', { name: 'About Data source' });
    await tip.hover();
    await expect(page.getByRole('tooltip')).toContainText('Where did the data come from?');
    // The pointer can move onto the words.
    await page.getByRole('tooltip').hover();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await tip.focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).exclude('.wordmark').analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  test('keeps an explanation on the screen at 320', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/browse');
    await page.locator('app-entry-list a').first().click();
    for (const name of ['the score', 'Data source', 'Performance measures']) {
      await page.getByRole('button', { name: `About ${name}` }).hover();
      const box = (await page.getByRole('tooltip').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      await page.mouse.move(0, 0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});

test('a link to a folded part opens it', async ({ page }) => {
  await page.goto('/about/policies#cite');
  await expect(page.getByRole('heading', { name: 'One entry' })).toBeVisible();
  await page.goto('/about');
  await expect(page.getByRole('heading', { name: 'Versions and history' })).toBeHidden();
  await page.getByRole('heading', { name: 'How entries are reviewed' }).click();
  await expect(page.getByRole('heading', { name: 'Versions and history' })).toBeVisible();
});
