import { AxeBuilder } from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';
import { url } from './pages';

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).exclude('.wordmark').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

test.describe('home', () => {
  test('has three figures that lead on, and no news', async ({ page }) => {
    await page.goto(url('/'));
    const figures = page.getByRole('region', { name: 'The Registry in figures' });
    await expect(figures.getByRole('link')).toHaveText([/published entries/, /journals/, /of 21 fields reported on average/]);
    for (const [name, to] of [['published entries', '/browse'], ['journals', '/journals'], ['of 21 fields', '/trends']] as const) {
      await expect(figures.getByRole('link', { name })).toHaveAttribute('href', to);
    }
    await expect(page.locator('main')).not.toContainText('News');
    await expect(page.locator('main').getByRole('link', { name: 'About the Registry' })).toHaveCount(0);
  });

  test('explains a transparency report and opens an example without a notice', async ({ page }) => {
    await page.goto(url('/'));
    const part = page.getByRole('region', { name: 'What is a DOME transparency report?' });
    await expect(part).toContainText('supplements the paper and shows how its machine learning was built and tested');
    await expect(part.getByRole('heading', { level: 3 })).toHaveText(['What it holds', 'Who checks it', 'Where it lives']);
    // One tick for each of the 21 fields.
    await expect(part.locator('app-report-drawing .tick')).toHaveCount(21);
    await part.getByRole('link', { name: 'See an example report' }).click();
    await expect(page).toHaveURL(/\/review\/[a-z0-9]+$/);
    await expect(page.locator('.field-card')).toHaveCount(21);
  });

  test('the search button turns orange with navy words', async ({ page }) => {
    for (const path of ['/', '/browse', '/journals']) {
      await page.goto(url(path));
      const button = page.locator('main').getByRole('button', { name: 'Search', exact: true });
      await button.hover();
      await expect(button).toHaveCSS('background-color', 'rgb(246, 103, 41)');
      await expect(button).toHaveCSS('color', 'rgb(11, 39, 53)');
    }
  });
});

test.describe('browse', () => {
  test('shows the total and the part of it on the screen, and sorts by fields reported', async ({ page }) => {
    await page.goto(url('/browse'));
    await expect(page.locator('#results-heading')).toHaveText(/^\d+ entries$/);
    await expect(page.getByText('Showing 1 to 20')).toBeVisible();
    await expect(page.getByLabel('Sort by').locator('option')).toHaveText(['Newest', 'Oldest', 'Highest fields reported', 'Lowest fields reported']);
    const scores = async () => (await page.locator('app-entry-list app-score-bar strong').allTextContents()).map((t) => parseInt(t, 10));
    await page.getByLabel('Sort by').selectOption('Highest fields reported');
    await expect.poll(async () => { const s = await scores(); return s.length > 1 && s.every((v, i) => !i || v <= s[i - 1]); }).toBe(true);
    await page.getByLabel('Sort by').selectOption('Lowest fields reported');
    await expect.poll(async () => { const s = await scores(); return s.length > 1 && s.every((v, i) => !i || v >= s[i - 1]); }).toBe(true);
  });

  test('marks an entry with a notice', async ({ page }) => {
    await page.goto(url('/browse?q=bat+calls'));
    await expect(page.locator('app-entry-list .state')).toHaveText(/Retracted/);
  });
});

test.describe('the journal search', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(url('/journals'));
    await expect(page.getByRole('region', { name: 'Journals in figures' }).getByRole('listitem')).toHaveCount(4);
  });

  test('offers the largest journals, then matches, and opens the marked one', async ({ page }) => {
    const box = page.getByRole('combobox', { name: 'Search journals' });
    await expect(page.getByRole('heading', { name: 'Where the entries are' })).toBeVisible();
    await box.focus();
    await expect(page.getByRole('listbox', { name: 'Journals with most entries' }).getByRole('option').first()).toContainText('entries');
    await box.fill('example');
    const list = page.getByRole('listbox', { name: 'Journals that match' });
    await expect(list.getByRole('option')).toHaveCount(2);
    await expect(box).toHaveAttribute('aria-expanded', 'true');
    await expectAccessible(page);
    await box.press('ArrowDown');
    const marked = list.getByRole('option', { selected: true });
    await expect(marked).toHaveCount(1);
    await expect(box).toHaveAttribute('aria-activedescendant', (await marked.getAttribute('id'))!);
    await box.press('Escape');
    await expect(list).toBeHidden();
    await expect(box).toHaveValue('example');
    await box.press('ArrowUp');
    await box.press('Enter');
    await expect(page).toHaveURL(/\/journals\/9100004$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Example Letters in Medicine' })).toBeVisible();
  });

  test('searches with Enter when no journal is marked', async ({ page }) => {
    const box = page.getByRole('combobox', { name: 'Search journals' });
    await box.fill('proteomics');
    await box.press('Enter');
    await expect(page).toHaveURL(/\/journals\?q=proteomics$/);
    await expect(page.getByRole('heading', { name: 'Journals that match "proteomics"' })).toBeVisible();
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(2);
    await page.getByRole('link', { name: 'All journals' }).click();
    await expect(page.getByRole('heading', { name: 'Using DOME Registry in publishing' })).toBeVisible();
    await expect(box).toHaveValue('');
  });

  test('says when nothing matches', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Search journals' }).fill('zzzz');
    await expect(page.locator('app-journal-search .none')).toHaveText('No journal in the list matches');
    await page.getByRole('combobox', { name: 'Search journals' }).press('Enter');
    await expect(page.getByRole('heading', { name: 'No journal matches' })).toBeVisible();
  });
});

test.describe('journals', () => {
  test('that use the Registry come first, with a way to pilot it', async ({ page }) => {
    await page.goto(url('/journals'));
    const part = page.getByRole('region', { name: 'Using DOME Registry in publishing' });
    await expect(part.getByRole('heading', { level: 3 })).toHaveText([
      'Journal of Example Genomics', 'Annals of Invented Bioinformatics',
    ]);
    const pilot = page.getByRole('region', { name: 'Pilot it at your journal' });
    await expect(pilot.getByRole('link', { name: 'contact@dome-ml.org' })).toHaveAttribute('href', 'mailto:contact@dome-ml.org');
    const table = page.getByRole('table');
    await expect(table.getByRole('row').nth(1)).toContainText('Uses DOME Registry');
    await expect(table.getByRole('link', { name: /DOME Observatory/ }).first()).toHaveAttribute(
      'href', 'https://observatory.dome-ml.org/journals?j=Journal%20of%20Example%20Genomics',
    );
  });

  test('have figures of their own', async ({ page }) => {
    await page.goto(url('/journals/9100001'));
    await expect(page.getByRole('heading', { name: 'Uses DOME Registry' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'See this journal in DOME Observatory' })).toHaveAttribute('href', /j=Journal%20of%20Example%20Genomics$/);
    await expect(page.getByRole('img', { name: /Entries by publication year, 2023 to 2026/ })).toBeVisible();
    await expect(page.locator('app-section-cards li')).toHaveCount(21);
    await page.goto(url('/journals/9100003'));
    await expect(page.getByRole('heading', { level: 1, name: 'Imaginary Structural Biology' })).toBeVisible();
    await expect(page.getByText('Uses DOME Registry')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'See this journal' })).toHaveCount(0);
  });
});

test('trends say what each chart shows and where its scale ends', async ({ page }) => {
  await page.goto(url('/trends'));
  await expect(page.getByText('where a full bar is 60%')).toBeVisible();
  await expect(page.locator('app-section-cards .scale')).toContainText('from 0% to 60%');
  await expect(page.locator('app-section-cards li')).toHaveCount(21);
  await expect(page.getByRole('img', { name: /Mean number of fields.*The scale runs from 7 to 21 fields/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /Entries by number of fields reported, from 8 to 21 of 21/ })).toBeVisible();
  await expect(page.getByText('The columns begin at 8')).toBeVisible();
  await expect(page.getByRole('img', { name: /Entries by publication year, 2018 to 2026/ })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});
