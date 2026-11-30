import { AxeBuilder } from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

const ENTRY = 'q5empty0dd';
const editor = `/submit/${ENTRY}?as=author`;
const copilot = `/submit/${ENTRY}/copilot?as=author`;

async function startDrafting(page: Page, answers = 3): Promise<void> {
  await page.goto(copilot);
  await page.getByLabel(/I am allowed to share this paper/).check();
  await page.getByRole('button', { name: 'Draft with DOME Copilot' }).click();
  await expect(page.getByRole('heading', { name: 'Drafting answers' })).toBeVisible();
  await expect
    .poll(async () => Number(await page.getByRole('progressbar').getAttribute('aria-valuenow')))
    .toBeGreaterThanOrEqual(answers);
}

/** Starts a run, closes the page and waits until the run has ended on its own. */
async function runWhileAway(page: Page): Promise<void> {
  await startDrafting(page, 1);
  await page.goto('/about');
  await page.waitForTimeout(6500);
}

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).exclude('.wordmark').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

const offer = (page: Page, count: number) =>
  page.getByText(`DOME Copilot drafted ${count} answers that are not in this entry yet.`);

test.describe('a Copilot run outlives the page', () => {
  test.slow();

  test('leaving asks nothing, and the page says that drafting goes on', async ({ page }) => {
    let asked = false;
    page.on('dialog', (d) => {
      asked = true;
      void d.accept();
    });
    await startDrafting(page);
    await expect(page.getByText('You can leave this page. Drafting continues')).toBeVisible();
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About' }).click();
    await expect(page.getByRole('heading', { name: 'About the Registry' })).toBeVisible();
    expect(asked).toBe(false);
  });

  test('coming back to the editor while it drafts shows the count and fills the fields', async ({ page }) => {
    await startDrafting(page);
    await page.goto(editor);
    await expect(page.getByText('DOME Copilot is still drafting.')).toBeVisible();
    await expectAccessible(page);
    await expect(page.getByText('21 left to check')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('DOME Copilot is still drafting.')).toHaveCount(0);
    await expect(page.getByText('We collected 11,842 chains')).toBeVisible();
    await expect(page.getByText(/not in this entry yet/)).toHaveCount(0);
  });

  test('coming back to the Copilot page shows the run and its end', async ({ page }) => {
    await startDrafting(page);
    await page.goto(copilot);
    await expect(page.getByRole('heading', { name: 'DOME Copilot is still drafting' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Draft ready' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Check the answers' }).click();
    await expect(page.getByText('21 left to check')).toBeVisible();
  });

  test('answers from a run that ended are offered once, and a cleared one stays cleared', async ({ page }) => {
    await runWhileAway(page);
    await page.goto(editor);
    await expect(offer(page, 21)).toBeVisible();
    await expect(page.getByText(/left to check/)).toHaveCount(0);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Add them' }).click();
    await expect(page.getByText('21 left to check')).toBeVisible();
    await expect(page.getByText('We collected 11,842 chains')).toBeVisible();
    await page.getByRole('button', { name: 'Clear Redundancy' }).click();
    await expect(page.locator('.save')).toContainText('Saved at', { timeout: 5_000 });
    await page.getByRole('link', { name: 'Draft with DOME Copilot' }).click();
    await expect(page.getByRole('heading', { name: 'Draft with DOME Copilot' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Which model' })).toBeVisible();
    await expect(page.getByText(/not in this entry yet/)).toHaveCount(0);
  });

  test('text a person wrote is never replaced', async ({ page }) => {
    await runWhileAway(page);
    await page.goto(editor);
    await page.getByLabel(/^D1/).fill('My own words.');
    await expect(offer(page, 20)).toBeVisible();
    await page.getByRole('button', { name: 'Add them' }).click();
    await expect(page.getByText('20 left to check')).toBeVisible();
    await expect(page.getByLabel(/^D1/)).toHaveValue('My own words.');
    await expect(page.locator('.save')).toContainText('Saved', { timeout: 5_000 });
    await expect(page.getByLabel(/^D1/)).toHaveValue('My own words.');
  });

  test('"Not now" hides the offer until the next visit', async ({ page }) => {
    await runWhileAway(page);
    await page.goto(copilot);
    await expect(offer(page, 21)).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(offer(page, 21)).toHaveCount(0);
    await page.goto(editor);
    await expect(offer(page, 21)).toBeVisible();
  });

  test('adding on the Copilot page leads to the check', async ({ page }) => {
    await runWhileAway(page);
    await page.goto(copilot);
    await page.getByRole('button', { name: 'Add them' }).click();
    await expect(page.getByText('21 answers were added to the entry.')).toBeVisible();
    await expect(page.getByText(/not in this entry yet/)).toHaveCount(0);
    await page.getByRole('link', { name: 'Check the answers' }).click();
    await expect(page.getByText('21 left to check')).toBeVisible();
  });

  test('a save by someone else during the add keeps their text and adds the rest', async ({ page }) => {
    await runWhileAway(page);
    await page.goto(editor);
    await expect(offer(page, 21)).toBeVisible();
    await page.evaluate((id) => {
      const save = (window as unknown as Record<string, (id: string, path: string, value: string) => void>)['exampleSaveByOther'];
      save(id, 'dataset/splits', 'Words from a curator.');
    }, ENTRY);
    await page.getByRole('button', { name: 'Add them' }).click();
    await expect(page.getByText('20 left to check')).toBeVisible();
    await expect(page.getByLabel(/^D4/)).toHaveValue('Words from a curator.');
    await expect(page.getByText(/not in this entry yet/)).toHaveCount(0);
  });

  test('stopping keeps the answers so far and nothing arrives later', async ({ page }) => {
    await startDrafting(page);
    await page.getByRole('button', { name: 'Stop drafting' }).click();
    await expect(page.getByRole('heading', { name: 'Drafting stopped' })).toBeVisible();
    await expect(page.getByText('The answers so far are saved in your entry.')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expectAccessible(page);
    const done = Number(await page.getByRole('progressbar').getAttribute('aria-valuenow'));
    expect(done).toBeLessThan(21);
    await page.getByRole('button', { name: 'Check what was drafted' }).click();
    await expect(page.getByText(`${done} left to check`)).toBeVisible();
    await page.waitForTimeout(6000);
    await expect(page.getByText(`${done} left to check`)).toBeVisible();
    await expect(page.getByText(/not in this entry yet/)).toHaveCount(0);
  });

  test('a run that was left can be stopped after coming back', async ({ page }) => {
    await startDrafting(page);
    await page.goto(copilot);
    await page.getByRole('button', { name: 'Stop drafting' }).click();
    await expect(page.getByRole('heading', { name: 'Drafting stopped' })).toBeVisible();
    await expect(page.getByText('The answers so far are saved in your entry.')).toBeVisible();
  });
});

test.describe('notes of a run', () => {
  test('show what was odd in the paper and what the final check found', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/submit/q5empty0dd/copilot?as=author&fast');
    await page.getByLabel(/I am allowed to share this paper/).check();
    await page.getByRole('button', { name: 'Draft with DOME Copilot' }).click();
    await expect(page.getByText('The paper has text that speaks to AI tools.')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('See page 4.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Draft ready' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Please look at these answers' })).toBeVisible();
    await expect(page.getByText('May disagree with each other.')).toBeVisible();
    await page.getByText('1 answer was improved in the final check').click();
    await expect(page.getByText('The methods name a weight penalty.')).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).exclude('.wordmark').analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('reach the curator', async ({ page }) => {
    await page.goto('/queue?as=curator&fast');
    await page.locator('a[href*="/reviewing/"]').first().click();
    await expect(page.getByRole('heading', { name: 'DOME Copilot found something odd in the paper' })).toBeVisible();
    await expect(page.getByText('See page 2.')).toBeVisible();
  });
});
