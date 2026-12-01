import { AxeBuilder } from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

const EDITOR = '/submit/q5empty0dd?as=author&fast';

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).exclude('.wordmark').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.describe('optional details', () => {
  test('stay closed until they are used, and never touch the score', async ({ page }) => {
    await page.goto(EDITOR);
    await expect(page.getByText('Add details (optional)')).toHaveCount(21);
    await expect(page.getByLabel('Links to the data')).toBeHidden();
    await page.getByText('Add details (optional)').first().click();
    await page.getByLabel('Links to the data').fill('https://data.example.org\nexample.org');
    await expect(page.getByText('Line 2: Enter a full web address')).toBeVisible();
    await expect(page.locator('.save')).toContainText('Saved, except for a detail');
    await page.getByLabel('Links to the data').fill('https://data.example.org\n');
    await expect(page.locator('.save')).toContainText('Saved at', { timeout: 5_000 });
    // Typing can go on: the empty line is still there. Leaving shows the saved form.
    await expect(page.getByLabel('Links to the data')).toHaveValue('https://data.example.org\n');
    await page.getByRole('button', { name: 'MIT to Data licences' }).click();
    await page.getByLabel('Data licences').focus();
    await expect(page.getByLabel('Links to the data')).toHaveValue('https://data.example.org/');
    await page.getByRole('radio', { name: 'Not reported' }).first().check();
    await expect(page.getByText('Details, 3 of 3 filled')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Clear Data are public' }).click();
    await expect(page.getByText('Details, 2 of 3 filled')).toBeVisible();
    await expect(page.getByText('0 of 21 fields reported')).toBeVisible();
  });

  test('a save by somebody else elsewhere does not lose them', async ({ page }) => {
    await page.goto(EDITOR);
    await page.getByText('Add details (optional)').first().click();
    await page.evaluate(() =>
      (window as unknown as { exampleSaveByOther: (...a: string[]) => void }).exampleSaveByOther('q5empty0dd', 'dataset/splits', 'Five folds'),
    );
    await page.getByRole('radio', { name: 'Yes', exact: true }).first().check();
    await expect(page.locator('.save')).toContainText('Saved at', { timeout: 6_000 });
    await expect(page.getByText('Someone else saved this entry')).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'Yes', exact: true }).first()).toBeChecked();
  });

  test('a published entry shows them as safe links under the answer', async ({ page }) => {
    await page.goto('/review/kq7m2xd0aa?fast');
    const link = page.locator('app-detail-list').getByRole('link', { name: 'https://data.example.org/foldmosaic' });
    await expect(link).toHaveAttribute('rel', 'nofollow noopener');
    await expect(page.locator('app-detail-list').getByRole('link', { name: 'CC-BY-4.0' })).toHaveAttribute('href', 'https://spdx.org/licenses/CC-BY-4.0.html');
    await expect(page.locator('app-detail-list dl')).toHaveCount(6);
    await page.goto('/review/kq7m2xd0aa/compare?from=2&to=3&fast');
    await expect(page.getByRole('heading', { name: 'Data availability, data licences' })).toBeVisible();
  });

  test('a reviewer can correct them', async ({ page }) => {
    await page.goto('/reviewing/s1y9ka5pqd?fast&as=curator');
    await page.getByRole('tab', { name: /All answers/ }).click();
    await page.getByRole('button', { name: 'Correct details of Data availability' }).click();
    await page.getByLabel('Data licences').fill('CC BY');
    await page.getByRole('button', { name: 'Save corrections' }).click();
    await expect(page.getByText('One of the details cannot be read yet.')).toBeVisible();
    await page.getByLabel('Data licences').fill('CC-BY-4.0');
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Save corrections' }).click();
    await page.locator('#reason-text').fill('The licence is on the data page.');
    await page.getByRole('dialog').getByRole('button', { name: 'Save corrections' }).click();
    await expect(page.getByText('The corrections are saved.').first()).toBeVisible();
    await expect(page.locator('#panel-all').getByRole('link', { name: 'CC-BY-4.0' })).toBeVisible();
  });
});
