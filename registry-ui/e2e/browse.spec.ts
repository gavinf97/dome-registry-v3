import { expect, test } from '@playwright/test';

test.describe('the filters on Browse', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/browse');
    await expect(page.locator('app-entry-list li').first()).toBeVisible();
  });

  test('hold years and how an entry was written, and nothing else', async ({ page }) => {
    await expect(page.locator('#filters legend')).toHaveText([/Publication year/, /How it was created/]);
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
        (await page.locator('app-entry-list .meta .year').allTextContents()).filter((y) => +y < 2022 || +y > 2024),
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

  test('count every entry as AI assisted or as manual', async ({ page }) => {
    const total = async (name: RegExp) => Number(await page.locator('.choice', { hasText: name }).locator('.count').textContent());
    const [all, ai, human] = [await total(/All/), await total(/AI assisted/), await total(/Manual/)];
    expect(ai + human).toBe(all);
    await expect(page.locator('.choice label')).toHaveText([/^\s*All/, /AI assisted \(DOME Copilot\)/, /Manual \(human\)/]);
    await page.getByRole('radio', { name: /Manual/ }).check();
    await expect(page.locator('#results-heading')).toContainText(`${human} `);
    await expect(page.locator('app-entry-list')).not.toContainText('AI assisted');
    await page.getByRole('radio', { name: /AI assisted/ }).check();
    await expect(page.locator('#results-heading')).toContainText(`${ai} `);
    await expect(page.locator('app-entry-list .ai')).toHaveCount(ai);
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
    await expect(page.locator(banner)).toContainText('inferred to be AI assisted');
    await page.goto('/review/b41ntz8w0q');
    await expect(page.locator(banner)).toContainText('Manually written entry');
  });
});

test.describe('moving around', () => {
  test('never says that nothing was found while it loads', async ({ page }) => {
    const said: string[] = [];
    await page.exposeFunction('heard', (text: string) => said.push(text));
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const heading = document.querySelector('#results-heading')?.textContent;
        if (heading) void (window as unknown as { heard: (t: string) => void }).heard(heading);
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    await page.goto('/browse');
    await expect(page.locator('app-entry-list li').first()).toBeVisible();
    expect(said).toContain('Loading entries');
    expect(said).not.toContain('No entries found');
  });

  test('going back shows the list at once, where the reader left it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto('/browse');
    const card = page.locator('app-entry-list a').nth(9);
    await card.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(200);
    await card.click();
    await expect(page.locator('.field-card').first()).toBeVisible();
    await page.evaluate(() => history.back());
    // The example server takes longer than this to answer.
    await expect(page.locator('app-entry-list li').first()).toBeVisible({ timeout: 150 });
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(before);
  });

  test('an entry shows its title at once from the card', async ({ page }) => {
    await page.goto('/browse');
    const link = page.locator('app-entry-list a').nth(2);
    const title = (await link.textContent())!;
    await link.evaluate((a: HTMLElement) => a.click());
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.locator('.field-card')).toHaveCount(21);
  });

  test('a filter keeps the scroll place, and a held arrow key makes one search', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.goto('/browse');
    const first = page.getByLabel('First year');
    await expect(first).toBeVisible();
    const radio = page.getByRole('radio', { name: /Manual/ });
    await radio.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    const length = await page.evaluate(() => history.length);
    await radio.check();
    await expect(page).toHaveURL(/authorship=human/);
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await first.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/yearFrom=2022/);
    expect(await page.evaluate(() => history.length)).toBe(length + 2);
  });
});

test.describe('a search on Browse', () => {
  const titles = (page: import('@playwright/test').Page) => page.locator('app-entry-list h3');

  test('puts the best match first and says when only the answers match', async ({ page }) => {
    await page.goto('/browse');
    await expect(page.getByLabel('Sort by')).toHaveValue('newest');
    await expect(page.getByLabel('Sort by').locator('option')).not.toContainText(['Best match']);
    await page.getByRole('searchbox').fill('support vector');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/\/browse\?q=support%20vector$/);
    await expect(page.getByLabel('Sort by')).toHaveValue('relevance');
    await expect(titles(page).first()).toContainText('Support vector machines');
    await expect(page.locator('app-entry-list li').first()).not.toContainText('Found in the answers');
  });

  test('keeps another order in the address', async ({ page }) => {
    await page.goto('/browse?q=protein');
    await page.getByLabel('Sort by').selectOption('newest');
    await expect(page).toHaveURL(/q=protein&sort=newest/);
    await page.reload();
    await expect(page.getByLabel('Sort by')).toHaveValue('newest');
    await page.getByLabel('Sort by').selectOption('relevance');
    await expect(page).toHaveURL(/\/browse\?q=protein$/);
  });

  test('names the other spellings it looked for', async ({ page }) => {
    await page.goto('/browse?q=svm');
    await expect(page.getByText('Also searched as support vector machine, SVC and SVR')).toBeVisible();
    await page.goto('/browse?q=protein');
    await expect(titles(page).first()).toBeVisible();
    await expect(page.getByText('Also searched as')).toHaveCount(0);
  });

  test('carries the words and years on to DOME Observatory', async ({ page }) => {
    const link = page.getByRole('region', { name: 'Find papers in DOME Observatory' }).getByRole('link');
    await page.goto('/browse');
    await expect(link).toHaveAttribute('href', 'https://observatory.dome-ml.org/search');
    await page.goto('/browse?q=protein%20%26%20rna&yearFrom=2020&yearTo=2024');
    await expect(link).toHaveAttribute('href', 'https://observatory.dome-ml.org/search?q=protein+%26+rna&year=2020-2024');
    await expect(link).toHaveAttribute('target', '_blank');
    await page.goto('/browse?q=nothingmatchesthis');
    await expect(page.getByRole('heading', { name: 'Nothing matches this search' })).toBeVisible();
    await expect(link).toHaveAttribute('href', /q=nothingmatchesthis$/);
  });

  test('shows DOME Observatory under the filters, or after the results on a phone', async ({ page }) => {
    const top = async (selector: string) => (await page.locator(selector).boundingBox())!;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/browse');
    await expect(titles(page).first()).toBeVisible();
    const filters = await top('#filters');
    const wide = await top('.observatory');
    expect(wide.y).toBeGreaterThanOrEqual(filters.y + filters.height);
    expect(Math.abs(wide.x - filters.x)).toBeLessThan(2);
    await page.setViewportSize({ width: 320, height: 800 });
    const results = await top('.results');
    expect((await top('.observatory')).y).toBeGreaterThanOrEqual(results.y + results.height);
  });
});
