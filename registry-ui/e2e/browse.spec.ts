import { expect, test } from '@playwright/test';

test.describe('the filters on Browse', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/browse');
    await expect(page.locator('app-entry-list li').first()).toBeVisible();
  });

  test('hold years and how an entry was written, and nothing else', async ({ page }) => {
    await expect(page.locator('#filters legend')).toHaveText([/Year of the paper/, /How it was written/]);
    await expect(page.getByLabel('First year')).toHaveValue('2018');
    await expect(page.getByLabel('Last year')).toHaveValue('2026');
  });

  test('move the years by keyboard, by dragging and by typing', async ({ page }) => {
    const first = page.getByLabel('First year');
    const last = page.getByLabel('Last year');
    await first.press('ArrowRight');
    await expect(page).toHaveURL(/yearFrom=2019/);
    const box = (await last.boundingBox())!;
    const at = (year: number) => box.x + 12 + ((year - 2018) / 8) * (box.width - 24);
    await page.mouse.move(at(2026), box.y + 14);
    await page.mouse.down();
    await page.mouse.move(at(2024), box.y + 14, { steps: 5 });
    await page.mouse.up();
    await expect(page).toHaveURL(/yearTo=2024/);
    await expect(page.getByRole('button', { name: /Years: 2019 to 2024/ })).toBeVisible();
    await page.getByRole('spinbutton', { name: 'From' }).fill('2022');
    await page.getByRole('spinbutton', { name: 'From' }).press('Enter');
    await expect(page).toHaveURL(/yearFrom=2022/);
    // The last list stays on the screen while the next one loads.
    await expect
      .poll(async () =>
        (await page.locator('app-entry-list .meta span:nth-child(2)').allTextContents()).filter((y) => +y < 2022 || +y > 2024),
      )
      .toEqual([]);
    // The track itself moves the nearer handle.
    await page.mouse.click(at(2021), box.y + 14);
    await expect(page).toHaveURL(/yearFrom=2021/);
  });

  test('keep the handles apart, on the record, and reachable at one year', async ({ page }) => {
    const from = page.getByRole('spinbutton', { name: 'From' });
    await from.fill('1200');
    await from.press('Enter');
    await expect(from).toHaveValue('2018');
    await from.fill('2090');
    await from.press('Enter');
    await expect(from).toHaveValue('2026');
    await expect(page.getByRole('button', { name: /From 2026/ })).toBeVisible();
    // Both handles stand at the end, and the first one can still be dragged away.
    const box = (await page.getByLabel('First year').boundingBox())!;
    await page.mouse.move(box.x + box.width - 12, box.y + 14);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 14, { steps: 5 });
    await page.mouse.up();
    await expect(page).toHaveURL(/yearFrom=2022/);
    await page.getByRole('button', { name: 'Reset filters' }).click();
    await expect(page).toHaveURL(/\/browse$/);
    await expect(page.getByLabel('First year')).toHaveValue('2018');
  });

  test('survive an address that makes no sense', async ({ page }) => {
    await page.goto('/browse?yearFrom=2024&yearTo=2020&authorship=robots');
    await expect(page.getByRole('button', { name: /Years: 2020 to 2024/ })).toBeVisible();
    await page.goto('/browse?yearFrom=abc&yearTo=99999');
    await expect(page.locator('app-entry-list li').first()).toBeVisible();
    await expect(page.locator('.chip')).toHaveCount(0);
  });

  test('keep entries without a record apart from those written by people', async ({ page }) => {
    const total = async (name: RegExp) => Number(await page.locator('.choice', { hasText: name }).locator('.count').textContent());
    const [all, ai, human, unknown] = [await total(/All/), await total(/AI assisted/), await total(/Manually/), await total(/Not recorded/)];
    expect(ai + human + unknown).toBe(all);
    await page.getByRole('radio', { name: /Manually written/ }).check();
    await expect(page.locator('#results-heading')).toContainText(`${human} `);
    await expect(page.locator('app-entry-list')).not.toContainText('AI assisted');
    await expect(page.locator('app-entry-list')).not.toContainText('not recorded');
    await page.getByRole('radio', { name: /AI assisted/ }).check();
    await expect(page.locator('#results-heading')).toContainText(`${ai} `);
    await expect(page.locator('app-entry-list .ai')).toHaveCount(ai);
    await page.getByRole('radio', { name: /Not recorded/ }).check();
    await expect(page.locator('#results-heading')).toContainText(`${unknown} `);
  });
});

test.describe('an entry says how it was written', () => {
  const banner = 'app-entry-disclosure';

  test('with what people did to the drafts', async ({ page }) => {
    await page.goto('/review/kq7m2xd0aa');
    await expect(page.locator(banner)).toContainText('AI assisted entry');
    await expect(page.locator(banner)).toContainText('AI draft, edited by a person');
    await expect(page.locator(banner)).toContainText('AI also drafted 2 optional details.');
    const counts = await page.locator(`${banner} li strong`).allTextContents();
    expect(counts.map(Number).reduce((a, b) => a + b)).toBe(21);
  });

  test('without claiming a check that v1 did not record', async ({ page }) => {
    await page.goto('/review/w4b6xz2dfi');
    await expect(page.locator(banner)).toContainText('no record of human checks');
    await expect(page.locator('article').first()).not.toContainText('A person checked each one');
    await page.goto('/review/f2x4ce8mrv');
    await expect(page.locator(banner)).toContainText('AI use not recorded');
    await page.goto('/review/b41ntz8w0q');
    await expect(page.locator(banner)).toContainText('Manually written entry');
  });
});
