import { AxeBuilder } from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';
import { url } from './pages';

const SECTION_PAGES = [
  '/about', '/about/team', '/about/governance', '/about/integrations', '/about/policies', '/about/privacy', '/about/support',
  '/help', '/guidelines', '/agent-skill', '/download', '/download/api',
];

const CONCEPT = 'https://doi.org/10.5281/zenodo.18301460';

async function violations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .exclude('.wordmark')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(' | ')}`);
}

for (const path of SECTION_PAGES) {
  test(`${path} starts closed, has an icon on the left of each title and passes with every part open`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(url(path));
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('main details[open]')).toHaveCount(0);

    await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true)));
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll('main h1, main h2, main .titled')].flatMap((title) => {
        if (title.closest('.dome-head')) return [];
        const mark = title.querySelector('.icon, img, app-copilot-mark, .letter');
        if (!mark) return [`no icon: ${title.textContent}`];
        const words = document.createRange();
        const text = [...title.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
        if (!text) return [`no words: ${title.textContent}`];
        words.selectNodeContents(text);
        const [a, b] = [mark.getBoundingClientRect(), words.getBoundingClientRect()];
        const beside = a.right <= b.left && a.top < b.bottom && a.bottom > b.top;
        return beside ? [] : [`not beside: ${title.textContent}`];
      }),
    );
    expect(bad).toEqual([]);
    expect(await violations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test('help says which states there are and how to ask for a notice or removal', async ({ page }) => {
  await page.goto(url('/help'));
  await page.getByRole('heading', { name: 'Change, claim or remove an entry' }).click();
  for (const state of ['Draft', 'Awaiting review', 'Declined', 'Released'])
    await expect(page.locator('.states').getByText(state, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ask for a notice or removal' })).toBeVisible();
  await page.getByRole('heading', { name: 'Find an entry' }).click();
  await expect(page.getByText(/GigaScience or GigaByte and as AI assisted otherwise/)).toBeVisible();
});

test('guidelines open each of the 21 questions in full, and training is on dome-ml.org', async ({ page }) => {
  await page.goto(url('/guidelines'));
  const main = page.locator('main');
  await expect(main.locator('details')).toHaveCount(21);
  await expect(main.getByText('In a Registry entry this is')).toHaveCount(21);
  await page.getByRole('heading', { name: '1.1 Provenance' }).click();
  await expect(main.getByText('What is the source of the data (database, publication, direct experiment)?')).toBeVisible();
  await expect(main.getByText('How were the sets split?')).toBeHidden();
  await page.getByRole('button', { name: 'Open all questions' }).click();
  await expect(main.locator('details[open]')).toHaveCount(21);
  await expect(main.locator('a[href*="github.com"]')).toHaveCount(0);
  const help = page.getByRole('navigation', { name: 'Help pages' });
  await expect(help.getByRole('link')).toHaveText(['Using the Registry', 'Guidelines']);
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Training' })).toHaveAttribute('href', 'https://dome-ml.org/training');
});

test('integrations show a logo for each service and leave out what is not there', async ({ page }) => {
  await page.goto(url('/about/integrations'));
  const main = page.locator('main');
  for (const name of ['Crossref', 'DOME Observatory', 'DOME Copilot', 'DOME agent skill']) {
    const logo = main.locator('li').filter({ has: page.getByRole('heading', { name, exact: true }) }).locator('img');
    await logo.scrollIntoViewIfNeeded();
    await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }
  await expect(main.getByText(/APICURON|DOME Wizard/)).toHaveCount(0);
  await main.getByRole('link', { name: 'About the agent skill' }).click();
  await expect(page).toHaveURL(/\/agent-skill$/);
});

test('links into a page open the part they name', async ({ page }) => {
  await page.goto(url('/about/support'));
  await expect(page.locator('h2#faq')).toBeVisible();
  await expect(page.getByText('Without a Google account')).toHaveCount(0);
  await page.goto('/about/policies#cite');
  await expect(page.getByRole('heading', { name: 'One entry' })).toBeVisible();
  await page.goto('/about/privacy#copilot');
  await expect(page.getByRole('heading', { name: 'With the default model' })).toBeVisible();
  await page.goto('/about#score');
  await expect(page.locator('h2#score')).toBeInViewport();
});

test.describe('the archive', () => {
  const answer = (page: Page, body: string) =>
    page.route('**/archive.json', (route) => route.fulfill({ contentType: 'application/json', body }));
  const card = (page: Page) => page.getByRole('region', { name: 'Latest archive' });

  test('links to the newest version as long as no version is recorded', async ({ page }) => {
    await answer(page, JSON.stringify({ conceptDoi: '10.5281/zenodo.18301460', conceptUrl: CONCEPT, versionDoi: null, versionUrl: null, version: null, date: null, entries: null, files: [] }));
    await page.goto(url('/download'));
    await expect(card(page).getByRole('link', { name: 'Open the latest archive' })).toHaveAttribute('href', CONCEPT);
    await expect(card(page).getByText('Version', { exact: true })).toHaveCount(0);
  });

  test('shows the version, the date, the number of entries and the files', async ({ page }) => {
    await answer(page, JSON.stringify({
      conceptDoi: '10.5281/zenodo.18301460', conceptUrl: CONCEPT,
      versionDoi: '10.5281/zenodo.1', versionUrl: 'https://doi.org/10.5281/zenodo.1', version: '2.0.0', date: '2026-12-01', entries: 1148,
      files: [{ name: 'entries.jsonl', size: 2_400_000, url: 'https://zenodo.org/records/1/files/entries.jsonl' }, { name: 'SHA256SUMS', size: 300 }],
    }));
    await page.goto(url('/download'));
    for (const text of ['2.0.0', '1 December 2026', '1,148', '2.4 MB', '300 B', 'SHA256SUMS'])
      await expect(card(page).getByText(text, { exact: true })).toBeVisible();
    await expect(card(page).getByRole('link', { name: '10.5281/zenodo.1', exact: true })).toHaveAttribute('href', 'https://doi.org/10.5281/zenodo.1');
    await expect(card(page).getByRole('link', { name: 'entries.jsonl' })).toBeVisible();
    await expect(card(page).getByRole('link', { name: 'Open the latest archive' })).toHaveAttribute('href', CONCEPT);
    expect(await violations(page)).toEqual([]);
  });

  for (const [name, body] of [['a broken file', '<html>'], ['an empty file', 'null']]) {
    test(`${name} leaves the link`, async ({ page }) => {
      await answer(page, body);
      await page.goto(url('/download'));
      await expect(card(page).getByRole('link', { name: 'Open the latest archive' })).toHaveAttribute('href', CONCEPT);
    });
  }
});
