import { AxeBuilder } from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';
import { url } from './pages';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).exclude('.wordmark').withTags(TAGS).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

async function expectFits(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

const start = (page: Page) => page.getByRole('button', { name: 'Draft with DOME Copilot' });
const agree = (page: Page) => page.getByLabel(/I am allowed to share this paper/);
const alert = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });
const pdf = { name: 'paper.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') };
const addPdf = (page: Page) => page.getByLabel(/PDF of the paper and any supplements/).setInputFiles(pdf);

/** Picks a provider in the list, after opening the rest of it when needed. */
async function provider(page: Page, name: string): Promise<void> {
  await page.locator('#own-provider').click();
  const list = page.locator('#provider-options');
  const option = list.locator('label').filter({ hasText: name });
  if (!(await option.count())) await list.getByRole('button', { name: /More providers/ }).click();
  await option.click();
  await expect(list).toBeHidden();
}

test.describe('setting up a submission', () => {
  for (const width of [320, 768, 1440]) {
    test(`says what is missing and goes to the first at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url('/submit', 'author'));
      await expect(agree(page)).toBeVisible();
      await expect(page.getByText(/To start:|Nothing is sent before/)).toHaveCount(0);
      // It looks unavailable until there is a paper, and a press still says what is missing.
      await expect(start(page)).toHaveAttribute('aria-disabled', 'true');
      await expect(page.getByText('Add the PDF of the paper above to start')).toBeVisible();
      await start(page).click({ force: true });
      await expect(alert(page, 'Add the PDF of the paper.')).toBeVisible();
      await expect(alert(page, 'Tick the box to agree.')).toBeVisible();
      await expect(alert(page, 'Choose a model.')).toBeVisible();
      await expect(page.locator('#choice-deepseek')).not.toBeChecked();
      await expect(page.locator('#choice-ai4eosc')).not.toBeChecked();
      await expect(page.locator('#pdf')).toBeFocused();
      await expect(page).toHaveURL(/\/submit(\?|$)/);
      await expectAccessible(page);
      await expectFits(page);
      await addPdf(page);
      await expect(alert(page, 'Add the PDF')).toHaveCount(0);
      await start(page).click({ force: true });
      await expect(page.locator('#choice-deepseek')).toBeFocused();
      await page.locator('#choice-deepseek').check();
      await start(page).click({ force: true });
      await expect(agree(page)).toBeFocused();
    });
  }

  test('no entry is made before everything is given', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await start(page).click({ force: true });
    await expect(page.locator('#pdf')).toBeFocused();
    await page.getByRole('link', { name: 'All my entries' }).click();
    await expect(page.getByRole('heading', { name: 'Untitled draft' })).toHaveCount(0);
  });

  test('the button is the last thing, after the agreement', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await expect(agree(page)).toBeVisible();
    const last = await page.evaluate(() => [...document.querySelectorAll('app-setup button, app-setup a, app-setup input')].at(-1)?.textContent);
    expect(last).toContain('Draft with DOME Copilot');
  });

  test('an own model is an address, a name and a key, and the host is named', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(url('/submit', 'author'));
    await addPdf(page);
    await page.locator('#choice-deepseek').check();
    await agree(page).check();
    await page.getByLabel(/Your own model/).check();
    await expect(agree(page)).not.toBeChecked();
    await start(page).click({ force: true });
    await expect(alert(page, 'Choose a provider.')).toBeVisible();
    await expect(alert(page, 'Give the model name.')).toBeVisible();
    await expect(alert(page, 'Give your API key.')).toBeVisible();
    await expect(page.locator('#own-provider')).toBeFocused();
    await provider(page, 'Another provider');
    await expect(alert(page, 'Give the API address.')).toBeVisible();
    await expectAccessible(page);
    await expectFits(page);
    await page.getByLabel('API address').fill('http://api.example.org/v1');
    await expect(alert(page, 'starts with https://')).toBeVisible();
    await page.getByLabel('API address').fill('https://models.example.net/v1');
    await page.getByLabel('Model name').fill('two words');
    await expect(alert(page, 'Write only the model name')).toBeVisible();
    await page.getByLabel('Model name').fill('@org/some-model:free');
    await page.getByLabel('API key', { exact: true }).fill('not-a-real-key');
    await page.getByLabel(/agree to send its text to models.example.net/).check();
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toContain('not-a-real-key');
    await start(page).click({ force: true });
    await expect(page.getByText('21 left to check')).toBeVisible({ timeout: 15_000 });
  });

  test('a provider needs no address, and another one asks for the key and the agreement again', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await page.getByLabel(/Your own model/).check();
    await provider(page, 'Mistral');
    await expect(page.getByLabel('API address')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Get your Mistral key' })).toBeVisible();
    await page.getByLabel('API key', { exact: true }).fill('not-a-real-key');
    await page.getByLabel(/agree to send its text to Mistral/).check();
    await provider(page, 'OpenAI');
    await expect(page.locator('#own-models option')).toHaveCount(2);
    await expect(page.getByLabel('API key', { exact: true })).toHaveValue('');
    await expect(agree(page)).not.toBeChecked();
    await page.locator('#choice-deepseek').check();
    await expect(page.locator('#own-provider')).toHaveCount(0);
  });

  test('the provider list stays open until a choice, works with keys alone, and folds the rest away', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await page.getByLabel(/Your own model/).check();
    const button = page.locator('#own-provider');
    const list = page.locator('#provider-options');
    await button.click();
    await expect(list).toBeVisible();
    await expect(list.getByText('Mistral')).toHaveCount(0);
    await expectAccessible(page);
    await page.keyboard.press('ArrowDown');
    await expect(list).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(list).toBeHidden();
    await expect(button).toContainText('Anthropic');
    await expect(button).toBeFocused();
    await button.click();
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await button.click();
    await page.locator('h1').first().click();
    await expect(list).toBeHidden();
  });

  test('small model mode can be chosen', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await page.getByLabel(/Your own model/).check();
    await page.getByText('Edit how Copilot drafts').click();
    await expect(page.getByLabel(/^Large model/)).toBeChecked();
    await page.getByLabel('Small model', { exact: true }).check();
    const how = page.getByRole('link', { name: /How this works/ });
    await expect(how).toHaveCount(4);
    expect(await how.evaluateAll((links) => links.map((a) => a.getAttribute('href')))).toEqual([
      '/about/copilot#large', '/about/copilot#short-context', '/about/copilot#large', '/about/copilot#small',
    ]);
    await expectAccessible(page);
    await expectFits(page);
  });

  test('offers no other address when only the listed hosts work', async ({ page }) => {
    await page.addInitScript(() => sessionStorage.setItem('example-known-hosts', '1'));
    await page.goto(url('/submit', 'author'));
    await page.getByLabel(/Your own model/).check();
    await page.locator('#own-provider').click();
    await page.getByRole('button', { name: /More providers/ }).click();
    await expect(page.locator('#provider-options').getByText('Mistral')).toBeVisible();
    await expect(page.locator('#provider-options').getByText('Another provider')).toHaveCount(0);
  });

  test('explains DOME Copilot beside the form and marks a returned draft', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    const aside = page.getByRole('complementary', { name: 'Help and drafts' });
    await expect(aside.getByText('Returned by a reviewer')).toHaveCount(1);
    await aside.getByRole('button', { name: 'About DOME Copilot' }).click();
    await expect(page.getByRole('dialog', { name: 'About DOME Copilot' })).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await aside.getByRole('link', { name: /Counting seabird nests/ }).click();
    await expect(page.getByRole('heading', { name: 'Set up your draft' })).toBeVisible();
    await expect(page.locator('#identifier')).toHaveCount(0);
    await page.locator('#choice-deepseek').check();
    await agree(page).check();
    await start(page).click({ force: true });
    await expect(page.getByText('21 left to check')).toBeVisible({ timeout: 15_000 });
  });

  test('the way by hand needs no model and no agreement', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await page.getByRole('button', { name: 'answer by hand' }).click();
    await expect(page.getByRole('heading', { name: 'Untitled draft' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Steps' }).locator('[aria-current=step]')).toContainText('Answers');
    await expect(page.locator('main').getByText(/Draft with DOME Copilot/)).toHaveCount(0);
  });
});

test.describe('a draft', () => {
  test.slow();

  test('opens the check by itself, tells its notes once, and "back" leads to the setup', async ({ page }) => {
    await page.goto('/submit?as=author');
    await addPdf(page);
    await page.locator('#choice-deepseek').check();
    await agree(page).check();
    await start(page).click({ force: true });
    await expect(page.getByRole('heading', { name: 'Drafting answers' })).toBeVisible();
    await expectAccessible(page);
    await expect(page.getByText('21 left to check')).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/submit\/new\w+$/);
    await expect(page.getByRole('region', { name: 'Notes from DOME Copilot' })).toContainText('Filled in from the paper: Title, Year');
    await expect(page.getByRole('button', { name: 'Add it' })).toBeVisible();
    await expect(page.locator('[aria-live=polite]').filter({ hasText: '21 answers to check.' })).toContainText('Filled in from the paper');
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Add it' }).click();
    await expect(page.locator('[id="field-publication/doi"]')).toHaveValue('10.5555/example.nothing');
    await expect(page.locator('[id="field-publication/doi"]')).toBeFocused();
    await expect(page.locator('.save')).toContainText('Saved at', { timeout: 5_000 });
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Submit with DOME Copilot' })).toBeVisible();
    await page.getByRole('link', { name: /Counting invented marbles/ }).click();
    await expect(page.getByText('21 left to check')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Notes from DOME Copilot' })).toHaveCount(0);
  });

  test('that fails can be tried again with the files still there', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await page.evaluate(() => sessionStorage.setItem('example-run-fails', '1'));
    await addPdf(page);
    await page.locator('#choice-deepseek').check();
    await agree(page).check();
    await start(page).click({ force: true });
    await expect(alert(page, 'The model did not answer')).toContainText('The answers so far are saved');
    await expect(page.getByRole('heading', { name: 'Drafting did not finish', level: 2 })).toBeFocused();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('21 left to check')).toBeVisible({ timeout: 15_000 });
  });

  test('that failed before a reload asks for the PDF again', async ({ page }) => {
    await page.goto(url('/submit/q5empty0dd/copilot', 'author'));
    await page.evaluate(() => sessionStorage.setItem('example-run-fails', '1'));
    await page.locator('#choice-deepseek').check();
    await agree(page).check();
    await start(page).click({ force: true });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await page.reload();
    await expect(page.getByText('Drafting ended early.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check what was drafted' })).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('#pdf')).toBeVisible();
    await addPdf(page);
    await page.locator('#choice-deepseek').check();
    await agree(page).check();
    await start(page).click({ force: true });
    await expect(page.getByText('21 left to check')).toBeVisible({ timeout: 15_000 });
  });

  test('with answers goes from the Copilot address to the check', async ({ page }) => {
    await page.goto(url('/submit/q2draft0aa/copilot', 'author'));
    await expect(page).toHaveURL(/\/submit\/q2draft0aa$/);
    await expect(page.getByText(/left to check/)).toBeVisible();
  });

  test('that came back shows what the reviewer asked for', async ({ page }) => {
    await page.goto(url('/submit/q3back0bb1', 'author'));
    const notice = page.getByRole('region', { name: 'Returned to you by a reviewer' });
    await expect(notice).toContainText('Please say how training and test proteins were separated.');
    await expect(page.getByText('Please say how training and test proteins were separated.')).toHaveCount(1);
  });
});

test.describe('states', () => {
  for (const width of [320, 1440]) {
    test(`my entries have a tab for each at ${width}, with a word and a count`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url('/my-entries', 'author'));
      const tabs = page.getByRole('navigation', { name: 'Entries by state' });
      await expect(tabs.getByRole('link')).toHaveText([/7\s+All/, /3\s+Draft/, /0\s+Awaiting review/, /0\s+Declined/, /3\s+Released/, /1\s+Removed/]);
      await expect(tabs.getByRole('link', { name: 'All' })).toHaveAttribute('aria-current', 'page');
      await tabs.getByRole('link', { name: 'Released' }).focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/state=published/);
      await expect(tabs.getByRole('link', { name: 'Released' })).toHaveAttribute('aria-current', 'page');
      await expect(tabs.locator('[aria-current]')).toHaveCount(1);
      await expect(page.locator('.row')).toHaveCount(3);
      await expect(page.locator('.row').first().getByRole('list', { name: 'Progress' }).locator('[aria-current=step]')).toHaveText('Released');
      await expectAccessible(page);
      await expectFits(page);
    });
  }

  test('the queue has the same tabs, with requests for removal', async ({ page }) => {
    await page.goto(url('/queue', 'admin'));
    const tabs = page.getByRole('navigation', { name: 'Queue by state' });
    await expect(tabs.getByRole('link', { name: 'To decide' })).toHaveAttribute('aria-current', 'page');
    await tabs.getByRole('link', { name: 'Removal requested' }).click();
    await expect(page.getByText('Reason given: The journal retracted the paper.')).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'To decide' })).toHaveText(/4/);
    await expectAccessible(page);
  });
});

test.describe('reviewing', () => {
  test('returns an entry to draft with a message', async ({ page }) => {
    await page.goto(url('/reviewing/s1y9ka5pqd', 'curator'));
    await page.getByRole('button', { name: 'Return to draft' }).click();
    const dialog = page.getByRole('dialog', { name: 'Return to draft' });
    await expect(dialog.getByRole('button', { name: 'Return to draft' })).toBeDisabled();
    await dialog.getByLabel('Message to the author').fill('Please name the test set.');
    await dialog.getByRole('button', { name: 'Return to draft' }).click();
    await expect(page.getByText('The entry is a draft again.').first()).toBeVisible();
    await expect(page.locator('app-page-band app-state-tag')).toHaveText(/Draft/);
  });

  test('adds and takes away a notice, removes and restores', async ({ page }) => {
    await page.goto(url('/reviewing/z1w3dq9hxc', 'admin'));
    await expect(page.getByRole('region', { name: 'The author asked for a notice or removal' })).toContainText('The journal retracted the paper.');
    await page.getByRole('button', { name: 'Add a notice' }).click();
    const dialog = page.getByRole('dialog');
    const add = dialog.getByRole('button', { name: 'Add the notice' });
    await dialog.getByLabel('Reason, shown to the public').fill('The paper was retracted.');
    await expect(add).toBeDisabled();
    await dialog.getByLabel('Retracted').check();
    await expectAccessible(page);
    await add.click();
    await expect(page.locator('app-page-band')).toContainText('Retracted');
    await page.getByRole('button', { name: 'Take away the notice' }).click();
    await dialog.getByLabel('Reason').fill('A mistake.');
    await dialog.getByRole('button', { name: 'Take away the notice' }).click();
    await expect(page.getByRole('button', { name: 'Add a notice' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove from public view' }).click();
    await dialog.getByLabel('Reason, shown to the public').fill('The paper was retracted.');
    await dialog.getByRole('button', { name: 'Remove from public view' }).click();
    await expect(page.locator('app-page-band app-state-tag')).toHaveText(/Removed/);
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await dialog.getByLabel('Reason').fill('It was corrected.');
    await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Remove from public view' })).toBeVisible();
  });

  test('a curator can add a notice and not remove', async ({ page }) => {
    await page.goto(url('/reviewing/s1y9ka5pqd', 'curator'));
    await expect(page.getByRole('button', { name: 'Add a notice' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove from public view' })).toHaveCount(0);
  });
});

test.describe('an entry page', () => {
  test('with a retraction says so before anything else', async ({ page }) => {
    await page.goto(url('/review/w4b6xz2dfi'));
    const notice = page.getByRole('region', { name: 'Retracted' });
    await expect(notice).toContainText('journal curator');
    await expect(notice).toContainText('2 October 2026');
    await expect(page).toHaveTitle(/^Retracted: /);
    await expect(page.locator('.cite-text')).toContainText('[Retracted]');
    await expectAccessible(page);
  });

  test('that was removed keeps the paper, the address and the reason', async ({ page }) => {
    await page.goto(url('/review/e7a5lv0jrm'));
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Forecasting phage host range');
    await expect(page.getByText('Vantongeren P, Calderari I')).toBeVisible();
    await expect(page.getByRole('link', { name: /^10\.5555/ })).toHaveAttribute('href', /^https:\/\/doi\.org\/10\.5555/);
    await expect(page.getByRole('region', { name: 'This entry was removed' })).toContainText('Removed by A registered user (DOME admin) on 2 September 2026');
    await expect(page.getByText('The authors found an error in the test set')).toBeVisible();
    await expect(page.getByText(/\/review\/e7a5lv0jrm$/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy citation' })).toBeVisible();
    await expect(page.locator('.field-card')).toHaveCount(0);
  });

  test('that was deleted shows what there is', async ({ page }) => {
    await page.goto(url('/review/removed000'));
    await expect(page.getByRole('heading', { level: 1, name: 'Entry removed000' })).toBeVisible();
    await expect(page.getByText('Removed by a DOME admin on 19 August 2026')).toBeVisible();
  });

  test('links a DOI only when it can be followed', async ({ page }) => {
    await page.goto(url('/review/n6f4sy7bku'));
    await expect(page.locator('.record').getByText('DOI pending')).toBeVisible();
    await expect(page.locator('a[href*="doi.org"][href*="pending"]')).toHaveCount(0);
    await expect(page.locator('.cite-text')).not.toContainText('pending');
  });
});

test('links beside the form open in a new tab, so that the form is kept', async ({ page }) => {
  await page.goto(url('/submit', 'author'));
  await page.getByLabel(/Your own model/).check();
  await provider(page, 'OpenAI');
  const outside = page.locator('main a[href^="http"], main a[href*="/about/privacy"], main a[href="/agent-skill"]');
  expect(await outside.count()).toBeGreaterThan(2);
  for (const link of await outside.all()) await expect(link).toHaveAttribute('target', '_blank');
  const [names] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: /agent skill/ }).first().click()]);
  await names.close();
  await expect(page.locator('#own-provider')).toContainText('OpenAI');
});

test.describe('a paper without machine learning', () => {
  const KEY = 'example-secret-key-1234567890';

  async function own(page: Page): Promise<void> {
    await page.getByLabel(/Your own model/).check();
    await provider(page, 'OpenAI');
    await page.getByLabel('Model name').fill('example-model-1');
    await page.getByLabel('API key').fill(KEY);
  }

  test('can be changed with the model kept and the key asked for again', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await addPdf(page);
    await own(page);
    await agree(page).check();
    await page.evaluate(() => sessionStorage.setItem('example-run-not-ml', '1'));
    await start(page).click({ force: true });
    await expect(alert(page, 'found no machine learning method')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Use another paper' }).click();

    await expect(page.getByText('Add another paper.')).toBeVisible();
    await expect(page.getByText('paper.pdf')).toHaveCount(0);
    await expect(page.locator('#own-provider')).toContainText('OpenAI');
    await expect(page.getByLabel('Model name')).toHaveValue('example-model-1');
    await expect(page.getByLabel('API key')).toHaveValue('');
    await expect(agree(page)).not.toBeChecked();
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(stored).not.toContain(KEY);

    await start(page).click({ force: true });
    await expect(alert(page, 'Add the PDF of the paper.')).toBeVisible();
    await addPdf(page);
    await page.getByLabel('API key').fill(KEY);
    await agree(page).check();
    await start(page).click({ force: true });
    await expect(page.getByText('21 left to check')).toBeVisible({ timeout: 15_000 });
  });

  test('that was found by its DOI leaves its entry and starts another', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await page.locator('#identifier').fill('10.5555/example.4499');
    await page.getByRole('button', { name: 'Find paper' }).click();
    await expect(page.getByText('Set from the identifier').first()).toBeVisible();
    await page.locator('#choice-deepseek').check();
    await agree(page).check();
    await page.evaluate(() => sessionStorage.setItem('example-run-not-ml', '1'));
    await start(page).click({ force: true });
    await page.getByRole('button', { name: 'Use another paper' }).click();
    await expect(page).toHaveURL(/\/submit(\?|$)/);
    await expect(page.getByText('Add another paper.')).toBeVisible();
    await expect(page.locator('#identifier')).toHaveValue('');
  });
});

for (const width of [320, 1440]) {
  test(`the info mark says which model was benchmarked at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(url('/submit', 'author'));
    await page.getByRole('button', { name: 'About the models' }).hover();
    const tip = page.getByRole('tooltip');
    await expect(tip).toContainText('We benchmarked DeepSeek');
    const box = (await tip.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await expectFits(page);
    await expectAccessible(page);
    await page.screenshot({ path: `test-results/tip-${width}.png` });
  });
}
