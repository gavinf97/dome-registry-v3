import { Page, expect, test } from '@playwright/test';
import { url } from './pages';

/** Counts full loads, and answers 404 for page code while `gone` says so, as after an update. */
async function open(page: Page, gone: (loads: number) => boolean): Promise<() => number> {
  let loads = 0;
  const started = new Set<string>();
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads++;
  });
  page.on('response', (r) => started.add(r.url()));
  await page.goto(url('/'));
  await page.waitForLoadState('networkidle');
  // What the site needs to start stays. Only the code of pages not opened yet can go.
  const kept = new Set(started);
  await page.route(/\/chunk-[^/]+\.js$/, (route) =>
    gone(loads) && !kept.has(route.request().url()) ? route.fulfill({ status: 404, body: '' }) : route.continue(),
  );
  return () => loads;
}

const guidelines = (page: Page) => page.getByRole('contentinfo').getByRole('link', { name: 'Guidelines' });

test('a link works in a tab that stayed open over an update', async ({ page }) => {
  const loads = await open(page, (n) => n === 1);
  await guidelines(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guidelines' })).toBeVisible();
  await expect(page).toHaveURL(/\/guidelines$/);
  expect(loads()).toBe(2);
});

test('a page that is still missing after the full load says so and does not repeat', async ({ page }) => {
  const loads = await open(page, () => true);
  await guidelines(page).click();
  await expect.poll(loads).toBe(2);
  await expect(page.getByRole('heading', { level: 1, name: 'This page did not load' })).toBeVisible();
  await page.waitForTimeout(3000);
  expect(loads()).toBe(2);
});

test('a site that is back within seconds opens the page', async ({ page }) => {
  const loads = await open(page, (n) => n === 1);
  let looks = 0;
  await page.route('**/index.html', (route) => (++looks < 3 ? route.fulfill({ status: 502, body: '' }) : route.continue()));
  await guidelines(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guidelines' })).toBeVisible({ timeout: 15_000 });
  expect(loads()).toBe(2);
});

test('a site that does not answer leaves a message and no broken page', async ({ page }) => {
  const loads = await open(page, () => true);
  await page.route('**/index.html', (route) => route.abort());
  await guidelines(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'This page did not load' })).toBeVisible({ timeout: 20_000 });
  expect(loads()).toBe(1);
});

test('a newer click ends an older recovery', async ({ page }) => {
  const loads = await open(page, () => true);
  await page.route('**/index.html', (route) => route.abort());
  await guidelines(page).click();
  await page.waitForTimeout(500);
  await page.getByRole('contentinfo').getByRole('link', { name: 'Trends' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Reporting trends' })).toBeVisible();
  await page.waitForTimeout(7000);
  await expect(page.getByRole('heading', { level: 1, name: 'Reporting trends' })).toBeVisible();
  expect(loads()).toBe(1);
});
