import { AxeBuilder } from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';
import { url } from './pages';

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).exclude('.wordmark').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

/** The page must not know a reload happened, so moves go through links and buttons. */
test.describe('finding entries', () => {
  test('the search on the home page opens a filtered list that can be shared', async ({ page }) => {
    await page.goto(url('/'));
    await page.getByLabel('Search entries by title').fill('kinases');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/browse\?q=kinases/);
    await expect(page.getByRole('heading', { name: '1 entry' })).toBeVisible();
    await page.getByRole('button', { name: /Words: kinases/ }).click();
    await expect(page).toHaveURL(/\/browse$/);
    await page.goBack();
    await expect(page.getByRole('heading', { name: '1 entry' })).toBeVisible();
  });

  test('a filter keeps keyboard focus and resets the page number', async ({ page }) => {
    await page.goto(url('/browse'));
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(/skip=20/);
    const radio = page.getByRole('radio', { name: /AI assisted/ });
    await radio.focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/authorship=ai/);
    await expect(page).not.toHaveURL(/skip=/);
    await expect(radio).toBeFocused();
  });

  for (const [from, to] of [
    ['/intro', '/'],
    ['/review', '/browse'],
    ['/search', '/browse'],
    ['/stats', '/statistics'],
    ['/DSW', '/sign-in\\?returnTo=%2Fsubmit'],
    ['/teams', '/about/team'],
    ['/governance', '/about/governance'],
    ['/policies', '/about/policies'],
    ['/integrations', '/about/integrations'],
    ['/privacy', '/about/privacy'],
    ['/privacy#copilot', '/about/privacy#copilot'],
    ['/support', '/about/support'],
    ['/faq', '/about/support#faq'],
    ['/api', '/download/api'],
    ['/help/api', '/download/api'],
  ]) {
    test(`the old address ${from} leads to ${to}`, async ({ page }) => {
      await page.goto(from);
      await expect(page).toHaveURL(new RegExp(`${to}$`));
    });
  }

  test('an old version says so and leads to the changes', async ({ page }) => {
    await page.goto(url('/review/kq7m2xd0aa/versions/2'));
    await expect(page.getByRole('heading', { name: 'You are viewing version 2' })).toBeVisible();
    await page.getByRole('link', { name: 'see what changed' }).click();
    await expect(page).toHaveURL(/compare\?from=2&to=3/);
    await expect(page.getByText('fields changed.')).toBeVisible();
  });
});

/** With the site unreachable. A site that answers is loaded again without asking, see stale-page.spec.ts. */
test('a page whose code does not load says so and can be loaded again', async ({ page }) => {
  await page.goto(url('/'));
  const code = /(chunk-.*\.js|\/index\.html)$/;
  await page.route(code, (route) => route.abort());
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Statistics' }).click();
  await expect(page.getByRole('heading', { name: 'This page did not load' })).toBeVisible({ timeout: 20_000 });
  await page.unroute(code);
  await page.getByRole('button', { name: 'Load the page again' }).click();
  await expect(page.getByRole('heading', { name: 'Statistics', level: 1 })).toBeVisible();
});

test.describe('keyboard', () => {
  test('the skip link is first and moves focus to the content', async ({ page }) => {
    await page.goto(url('/about'));
    await page.locator('body').press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
  });

  test('the account menu opens, lists the links and closes on Escape with focus back', async ({ page }) => {
    await page.goto(url('/', 'curator'));
    const button = page.getByRole('button', { name: /account menu/ });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('link', { name: 'Review queue' })).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'My entries' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
    await expect(page.getByRole('link', { name: 'Review queue' })).toBeHidden();
  });

  test('the menu on a phone opens, closes on Escape and closes after a choice', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(url('/'));
    const button = page.getByRole('button', { name: 'Menu' });
    await button.press('Enter');
    await expect(page.getByRole('link', { name: 'Statistics', exact: true }).first()).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
    await button.press('Enter');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Journals' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Journals' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
    await expect(page.locator('main')).toBeFocused();
  });

  test('arrow keys move between tabs', async ({ page }) => {
    await page.goto(url('/agent-skill'));
    await page.getByRole('tab', { name: 'Claude Code' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'claude.ai' })).toBeFocused();
    await expect(page.getByRole('tabpanel', { name: 'claude.ai' })).toBeVisible();
    await page.keyboard.press('End');
    await expect(page.getByRole('tab', { name: 'Other agents' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Claude Code' })).toBeFocused();
    for (const name of ['claude.ai', 'Codex', 'Gemini CLI', 'Other agents']) {
      await page.getByRole('tab', { name }).click();
      await expectAccessible(page);
    }
  });

  test('a dialog holds focus, closes on Escape and gives focus back', async ({ page }) => {
    await page.goto(url('/reviewing/s1y9ka5pqd', 'curator'));
    const decline = page.getByRole('button', { name: 'Decline' });
    await decline.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Decline this submission' });
    await expect(dialog).toBeVisible();
    await expectAccessible(page);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      const outside = await page.evaluate(() => {
        const active = document.activeElement;
        return !!active && active !== document.body && !active.closest('dialog');
      });
      expect(outside).toBe(false);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(decline).toBeFocused();
  });
});

test.describe('writing an entry', () => {
  test('a visitor is sent to sign in and comes back', async ({ page }) => {
    await page.goto('/my-entries');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await page.getByRole('button', { name: 'Continue with ORCID' }).click();
    await expect(page.getByRole('heading', { name: 'My entries' })).toBeVisible();
  });

  test('Submit shows nothing but the sign-in to a visitor', async ({ page }) => {
    await page.goto('/submit');
    await expect(page.getByRole('heading', { name: 'Sign in to submit' })).toBeVisible();
    await expect(page.locator('main').getByText(/copilot/i)).toHaveCount(0);
    await expect(page.locator('main input')).toHaveCount(0);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Continue with ORCID' }).click();
    await expect(page.getByRole('heading', { name: 'Your paper' })).toBeVisible();
  });

  test('a paper needs no DOI and can have many supplements', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await page.getByLabel(/PDF of the paper and any supplements/).setInputFiles(
      ['paper.pdf', ...Array.from({ length: 30 }, (_, i) => `s${i + 1}.pdf`)].map(pdf),
    );
    await expect(page.getByRole('button', { name: 'Remove s30.pdf' })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Draft with DOME Copilot' }).click();
    await expect(page.getByRole('heading', { name: 'What DOME Copilot reads' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove s30.pdf' })).toBeVisible();
    await page.getByLabel(/I am allowed to share this paper/).check();
    await page.getByRole('button', { name: 'Draft with DOME Copilot' }).click();
    await expect(page.getByRole('heading', { name: 'Draft ready' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Filled in from the paper:.*Title, Year/)).toBeVisible();
    await expect(page.getByText(/we could not confirm that it is for this paper/)).toBeVisible();
    await expectAccessible(page);
  });

  test('an entry can be started by hand with nothing, and a wrong DOI says how to go on', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await page.getByLabel('DOI', { exact: true }).fill('10.5555/nothing');
    await page.getByRole('button', { name: 'Answer by hand' }).click();
    await expect(page.locator('#identifier-problem')).toContainText('empty the field');
    await page.getByLabel('DOI', { exact: true }).fill('');
    await page.getByRole('button', { name: 'Answer by hand' }).click();
    await expect(page.getByRole('heading', { name: 'Untitled draft' })).toBeVisible();
  });

  test('from a DOI through Copilot to review', async ({ page }) => {
    await page.goto(url('/submit', 'author'));
    await expect(page.getByRole('img', { name: 'DOME Copilot' })).toBeVisible();
    await page.getByRole('button', { name: 'Draft with DOME Copilot' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Add the PDF of the paper or its DOI' })).toBeVisible();
    await expect(page.getByLabel(/PDF of the paper and any supplements/)).toBeFocused();
    await page.getByLabel('DOI', { exact: true }).fill('10.5555/example.4499');
    await page.getByRole('button', { name: 'Find paper' }).click();
    await expect(page.getByText('Set from the identifier').first()).toBeVisible();
    await page.getByRole('button', { name: 'Draft with DOME Copilot' }).click();

    const start = page.getByRole('button', { name: 'Draft with DOME Copilot' });
    await expect(start).toBeDisabled();
    await page.getByLabel(/I am allowed to share this paper/).check();
    await start.click();
    await expect(page.getByRole('heading', { name: 'Draft ready' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '21');
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Check the answers' }).click();

    await expect(page.getByText('21 left to check')).toBeVisible();
    // The evidence survived, so value, quote, page and proof went back as they came.
    await expect(page.getByText('We collected 11,842 chains')).toBeVisible();
    await expect(page.getByText('then edited')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send for review' })).toBeDisabled();
    await page.getByRole('button', { name: 'Accept Data availability' }).click();
    await page.getByRole('button', { name: 'Clear Redundancy' }).click();
    await expect(page.getByText('19 left to check')).toBeVisible();
    for (let left = await page.getByRole('button', { name: /^Accept / }).count(); left > 0; left--) {
      await page.getByRole('button', { name: /^Accept / }).first().click();
    }
    await expect(page.getByText('All drafted answers are checked.')).toBeVisible();
    await expect(page.locator('.save')).toContainText('Saved');
    await page.getByRole('button', { name: 'Send for review' }).click();
    await expect(page.getByText('Choose whether to show your name first.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show my name' })).toBeFocused();
    await page.getByRole('button', { name: 'Keep it hidden' }).click();
    await page.getByRole('button', { name: 'Send for review' }).click();
    await expect(page.getByRole('heading', { name: 'Sent for review' })).toBeVisible();
    await expectAccessible(page);
  });

  test('a key is asked for agreement again and is forgotten when the choice changes', async ({ page }) => {
    await page.goto(url('/submit/q5empty0dd/copilot', 'author'));
    await expect(page.getByText('4 of 5 runs left today')).toBeVisible();
    await page.getByLabel(/I am allowed to share/).check();
    await page.getByLabel(/^Your API key/).check();
    await expect(page.getByLabel(/I am allowed to share/)).not.toBeChecked();
    await page.getByLabel('API key', { exact: true }).fill('not-a-real-key');
    await expectAccessible(page);
    await page.getByLabel('API', { exact: true }).selectOption({ label: 'Mistral' });
    await expect(page.getByLabel('API key', { exact: true })).toHaveValue('');
    await page.getByLabel('API key', { exact: true }).fill('not-a-real-key');
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toContain('not-a-real-key');
  });

  test('any model name can be given with a key, and it is needed to start', async ({ page }) => {
    await page.goto(url('/submit/q5empty0dd/copilot', 'author'));
    await page.getByLabel(/^Your API key/).check();
    await page.getByLabel('API key', { exact: true }).fill('not-a-real-key');
    await page.getByLabel(/I am allowed to share/).check();
    const start = page.getByRole('button', { name: 'Draft with DOME Copilot' });
    await expect(page.getByText('give the model name')).toBeVisible();
    await expect(start).toBeDisabled();
    await page.getByLabel('Model name').fill('models/some thing');
    await expect(page.getByText('Write only the model name')).toBeVisible();
    await expectAccessible(page);
    await page.getByLabel('Model name').fill('a-model-of-next-year');
    await expect(start).toBeEnabled();
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const radio = (await page.getByLabel(/^Default model/).boundingBox())!;
      const words = (await page.getByText('Default model', { exact: true }).boundingBox())!;
      expect(words.x - radio.x - radio.width).toBeLessThan(30);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
  });

  test('a drafted entry leads to the check and does not offer Copilot again by itself', async ({ page }) => {
    await page.goto(url('/submit/q5empty0dd', 'author'));
    await expect(page.getByRole('link', { name: 'Draft with DOME Copilot instead' })).toBeVisible();
    await page.goto(url('/submit/q5empty0dd/copilot', 'author'));
    await page.getByLabel(/I am allowed to share/).check();
    await page.getByRole('button', { name: 'Draft with DOME Copilot' }).click();
    await page.getByRole('button', { name: 'Check the answers' }).click({ timeout: 15_000 });
    await expect(page.getByText('21 left to check')).toBeVisible();
    await expect(page.locator('main').getByRole('link', { name: /Draft with DOME Copilot/ })).toHaveCount(0);
    await expect(page.getByText(/optional details/)).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'DOME Copilot has drafted this entry' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Draft with DOME Copilot' })).toHaveCount(0);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Draft again' }).click();
    await expect(page.getByRole('button', { name: 'Draft with DOME Copilot' })).toBeVisible();
  });

  test('Save draft answers when everything is saved already', async ({ page }) => {
    await page.goto(url('/submit/q2draft0aa', 'author'));
    await expect(page.locator('.save')).toContainText('All changes saved');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.locator('.save')).toContainText('Saved at');
  });

  test('typing saves by itself', async ({ page }) => {
    await page.goto(url('/submit/q2draft0aa', 'author'));
    await page.getByLabel(/^D1/).fill('No. The authors give no reason.');
    await expect(page.locator('.save')).toContainText('not saved yet');
    await expect(page.locator('.save')).toContainText('Saved at', { timeout: 5_000 });
  });

  test('a clash keeps the typed text and asks which to keep', async ({ page }) => {
    await page.goto(url('/submit/q2draft0aa', 'author'));
    await page.getByLabel(/^D2/).fill('My own words about the data.');
    await page.evaluate(() => {
      const save = (window as unknown as Record<string, (id: string, path: string, value: string) => void>)['exampleSaveByOther'];
      save('q2draft0aa', 'dataset/provenance', 'Words from a curator.');
    });
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByRole('heading', { name: 'Someone else saved this entry' })).toBeVisible();
    await expect(page.getByLabel(/^D2/)).toHaveValue('My own words about the data.');
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Keep my text' }).click();
    await expect(page.locator('.save')).toContainText('Saved at');
    await expect(page.getByLabel(/^D2/)).toHaveValue('My own words about the data.');
  });

  test('leaving with a clash asks first', async ({ page }) => {
    await page.goto(url('/submit/q2draft0aa', 'author'));
    await page.getByLabel(/^D2/).fill('My own words about the data.');
    await page.evaluate(() => {
      const save = (window as unknown as Record<string, (id: string, path: string, value: string) => void>)['exampleSaveByOther'];
      save('q2draft0aa', 'dataset/provenance', 'Words from a curator.');
    });
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByRole('heading', { name: 'Someone else saved this entry' })).toBeVisible();
    let asked = '';
    page.once('dialog', (d) => {
      asked = d.message();
      void d.dismiss();
    });
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About' }).click();
    await expect.poll(() => asked).toContain('not saved');
    await expect(page.getByLabel(/^D2/)).toHaveValue('My own words about the data.');
  });

  test('a token is shown once', async ({ page }) => {
    await page.goto(url('/account', 'author'));
    await page.getByRole('button', { name: 'Create token' }).click();
    await expect(page.getByText('Give the token a name')).toBeVisible();
    await page.getByLabel('Name of the new token').fill('Test');
    await page.getByRole('button', { name: 'Create token' }).click();
    await expect(page.getByRole('heading', { name: 'Copy this token now' })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'I have copied it' }).click();
    await expect(page.getByText('dome_example')).toHaveCount(0);
  });
});

test.describe('account', () => {
  test('a failed login says what happened and offers the services again', async ({ page }) => {
    await page.goto('/login?error=login_expired');
    await expect(page.getByRole('alert')).toContainText('took too long');
    await expect(page.getByRole('button', { name: 'Continue with ORCID' })).toBeVisible();
  });

  test('"sign in again" works while signed in and leads back to the account', async ({ page }) => {
    await page.goto(url('/login?error=sign_in_again', 'author'));
    await expect(page.getByRole('alert')).toContainText('within 15 minutes');
    await page.getByRole('button', { name: 'Continue with ORCID' }).click();
    await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible();
  });

  test('an email link is confirmed by a press, and the token leaves the address', async ({ page }) => {
    await page.goto('/account/confirm-email?fast&as=author#token=abc');
    await expect(page.getByRole('button', { name: 'Confirm this address' })).toBeVisible();
    await expect(page).not.toHaveURL(/token/);
    await page.getByRole('button', { name: 'Confirm this address' }).click();
    await expect(page.getByText('Your address is confirmed.')).toBeVisible();
  });

  test('an email link opened signed out asks to sign in and does not pass the token on', async ({ page }) => {
    await page.goto('/account/confirm-email?fast&as=visitor#token=abc');
    await expect(page.getByText('then open the link in your email again.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' }).last()).not.toHaveAttribute('href', /abc/);
  });

  test('the name question is asked once', async ({ page }) => {
    await page.goto(url('/account', 'author'));
    await page.getByRole('button', { name: 'Keep it hidden' }).click();
    await expect(page.getByText('Show your name?')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible();
    await expect(page.getByText('Show your name?')).toHaveCount(0);
  });
});

test.describe('reviewing', () => {
  for (const [path, as, heading] of [
    ['/reviewing/s1y9ka5pqd', 'curator', 'Learning protein interaction sites'],
    ['/queue', 'curator', 'Review queue'],
    ['/submit/q3back0bb1', 'author', 'Predicting metal binding sites'],
    ['/my-entries', 'author', 'My entries'],
    ['/review/kq7m2xd0aa', 'author', 'FoldMosaic'],
  ] as const) {
    test(`the address ${path} used in emails opens`, async ({ page }) => {
      await page.goto(url(path, as));
      await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
    });
  }

  test('assigning several entries reports the ones that failed', async ({ page }) => {
    await page.goto(url('/queue', 'admin'));
    await page.getByLabel('Choose Learning protein interaction sites').check();
    await page.getByLabel('Choose SplicePath').check();
    await page.getByRole('button', { name: 'Assign 2 entries' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').fill('kwame');
    await expect(dialog.getByRole('option', { name: /Kwame Osafo/ })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('SplicePath');
    await expect(page.getByRole('alert')).toContainText('does not review for the journal');
    await expectAccessible(page);
  });

  test('a request to withdraw shows its reason, also without an owner', async ({ page }) => {
    await page.goto(url('/queue?state=withdrawal_requested', 'admin'));
    await expect(page.getByText('Reason given: The journal retracted the paper.')).toBeVisible();
    await expect(page.getByText('No owner.')).toBeVisible();
  });

  test('a curator approves, with a tick before the button works', async ({ page }) => {
    await page.goto(url('/queue', 'curator'));
    await page.getByRole('link', { name: 'Learning protein interaction sites' }).click();
    await page.getByRole('button', { name: 'Approve and publish' }).click();
    const dialog = page.getByRole('dialog', { name: 'Publish version 2' });
    const confirm = dialog.getByRole('button', { name: 'Approve and publish' });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/I have read the answers/).check();
    await confirm.click();
    await expect(page.getByText('Version 2 is published.').first()).toBeVisible();
    await expect(page.getByText('This entry is not waiting for a decision.')).toBeVisible();
  });

  test('a curator sees no admin controls, and an admin does', async ({ page }) => {
    await page.goto(url('/reviewing/s1y9ka5pqd', 'curator'));
    await expect(page.getByRole('tab', { name: 'History' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Entry controls' })).toHaveCount(0);
    await page.goto(url('/reviewing/s1y9ka5pqd', 'admin'));
    await page.getByRole('tab', { name: 'Entry controls' }).click();
    await page.getByRole('button', { name: 'Remove for good' }).click();
    const dialog = page.getByRole('dialog', { name: 'Remove this entry for good' });
    const confirm = dialog.getByRole('button', { name: 'Remove for good' });
    await dialog.getByLabel(/Reason/).fill('A test');
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/Type s1y9ka5pqd/).fill('s1y9ka5pqd');
    await expect(confirm).toBeEnabled();
    await expectAccessible(page);
  });

  test('a curator of another journal is refused', async ({ page }) => {
    await page.goto(url('/reviewing/s1y9ka5pqd', 'author'));
    await expect(page.getByRole('alert')).toContainText('belongs to a journal that you do not review for');
  });

  test('notes and messages are kept apart', async ({ page }) => {
    await page.goto(url('/reviewing/s1y9ka5pqd', 'curator'));
    await page.getByRole('tab', { name: /Notes and messages/ }).click();
    await page.getByLabel('Note to reviewers').fill('Only for us.');
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(page.locator('.private')).toContainText('Only for us.');
    await expect(page.locator('.conversation:not(.private)')).not.toContainText('Only for us.');
    await expectAccessible(page);
  });

  test('an admin gives a curator access with an end date', async ({ page }) => {
    await page.goto(url('/admin/journals/9100002', 'admin'));
    await page.getByRole('combobox', { name: 'Person' }).fill('mara');
    await expect(page.getByRole('option', { name: /Mara Lindqvist/ })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.getByLabel(/Last day/).fill('2027-06-30');
    await page.getByRole('button', { name: 'Add curator' }).click();
    await expect(page.getByText('ends on 30 Jun 2027')).toBeVisible();
  });
});

test.describe('news and events', () => {
  test('is in the main menu, and its tabs and pages work by keyboard', async ({ page }) => {
    await page.goto(url('/about'));
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'News & Events' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'News & Events' })).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('heading', { name: 'Latest news' })).toBeFocused();
    await expectAccessible(page);

    await page.getByRole('tab', { name: 'News' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/news#events$/);
    await expect(page.getByRole('heading', { name: 'Upcoming and past events' })).toBeVisible();
    await expectAccessible(page);
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true');
  });
});
