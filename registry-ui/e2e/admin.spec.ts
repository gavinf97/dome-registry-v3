import { AxeBuilder } from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';
import { url } from './pages';

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).exclude('.wordmark').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

test.describe('administration', () => {
  test('opens on the overview, and a tile leads to the entries it counts', async ({ page }) => {
    await page.goto(url('/admin', 'admin'));
    await expect(page).toHaveURL(/\/admin\/overview/);
    await expect(page.getByRole('heading', { level: 1, name: 'Administration' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: /Journal requests 2/ })).toBeVisible();
    await expect(page.getByText('An entry has waited 9 days for review')).toBeVisible();
    await expect(page.getByText('Only the addresses listed in the server settings get mail')).toBeVisible();
    await expect(page.getByText('2 emails were held back, counted since the start')).toBeVisible();
    await page.getByRole('link', { name: /awaiting review, the oldest for 9 days/ }).click();
    await expect(page).toHaveURL(/\/admin\/entries\?state=submitted&sort=waiting/);
    await expect(page.getByRole('row')).toHaveCount(4);
  });

  test('entries are filtered by state, notice and journal, and open for review', async ({ page }) => {
    await page.goto(url('/admin/entries', 'admin'));
    await expect(page.locator('.count-line').getByRole('status')).toHaveText('26 entries');
    await page.getByRole('link', { name: /Released/ }).click();
    await expect(page).toHaveURL(/state=published/);
    await page.getByLabel('Notice').selectOption('true');
    await expect(page.locator('.count-line').getByRole('status')).toHaveText('1 entry');
    await expect(page.getByRole('cell', { name: /Retracted/ })).toBeVisible();
    await page.getByRole('button', { name: /^With a notice/ }).click();
    await expect(page).not.toHaveURL(/flagged/);

    await page.getByRole('combobox', { name: 'Journal' }).fill('example genomics');
    await expect(page.getByRole('option', { name: /Journal of Example Genomics/ })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/journal=9100001/);
    await page.getByRole('button', { name: /Journal: Journal of Example Genomics/ }).click();
    await expect(page).not.toHaveURL(/journal=/);
    await expect(page.getByRole('combobox', { name: 'Journal' })).toHaveValue('');
    await page.getByRole('link', { name: /FoldMosaic/ }).click();
    await expect(page).toHaveURL(/\/reviewing\/kq7m2xd0aa/);
  });

  test('a person is found by role, and their entries are listed', async ({ page }) => {
    await page.goto(url('/admin/accounts', 'admin'));
    await page.getByLabel('Role').selectOption('admin');
    await expect(page.locator('.count-line').getByRole('status')).toHaveText('1 account');
    await expect(page.getByRole('row', { name: /Rowan Ellery/ })).toContainText('DOME admin');
    await page.getByLabel('Role').selectOption('');
    await page.getByLabel('Name, email or ORCID iD').fill('mara');
    await page.keyboard.press('Enter');
    await page.getByRole('link', { name: 'Mara Lindqvist' }).click();
    await expect(page).toHaveURL(/\/admin\/accounts\/acc-mara/);
    await expect(page).toHaveTitle(/Mara Lindqvist/);
    await page.getByRole('link', { name: 'See them in the list of entries' }).click();
    await expect(page.getByRole('button', { name: /Owner: Mara Lindqvist/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /FoldMosaic/ })).toBeVisible();
  });

  test('a curator role is given with an end date and ended with a reason', async ({ page }) => {
    await page.goto(url('/admin/accounts/acc-mara', 'admin'));
    await page.getByRole('button', { name: 'Give the role' }).click();
    await expect(page.getByRole('alert')).toHaveText('Choose a journal from the list.');
    await page.getByRole('combobox', { name: 'Journal' }).fill('invented');
    await expect(page.getByRole('option', { name: /Annals of Invented/ })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.getByLabel(/Last day/).fill('2027-06-30');
    await page.getByRole('button', { name: 'Give the role' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('entries of Annals of Invented Bioinformatics until 30 Jun 2027');
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Give the role' }).click();
    await expect(page.getByText('Mara Lindqvist is now a curator of Annals of Invented Bioinformatics.').first()).toBeVisible();
    await expect(page.getByText('ends on 30 Jun 2027')).toBeVisible();
    await expect(page.getByText('Working', { exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Journal' })).toHaveValue('');

    await page.getByRole('button', { name: /End role/ }).click();
    const end = page.getByRole('dialog').getByRole('button', { name: 'End the role' });
    await expect(end).toBeDisabled();
    await page.getByLabel('Reason').fill('Left the journal.');
    await end.click();
    await expect(page.getByText('Taken away', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /End role/ })).toHaveCount(0);
  });

  test('a role without a journal team says so, and a bad login gives no value to copy', async ({ page }) => {
    await page.goto(url('/admin/accounts/acc-kwame', 'admin'));
    await expect(page.getByText('Not working yet')).toBeVisible();
    await expect(page.getByRole('link', { name: 'start the team of Imaginary Structural Biology' })).toHaveAttribute('href', '/admin/journals/9100003');
    await expect(page.getByText('https://orcid.example.org|subject-of-acc-kwame')).toBeVisible();
    await expect(page.getByText(/did not add this login/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Copy/ })).toHaveCount(1);
    await expect(page.getByText(/cannot be made on the site/)).toBeVisible();
  });

  test('an account is suspended with a reason and restored, but never your own', async ({ page }) => {
    await page.goto(url('/admin/accounts/acc-tomas', 'admin'));
    await page.getByRole('button', { name: 'Suspend account' }).click();
    await page.getByLabel('Reason').fill('Asked for it.');
    await page.getByRole('dialog').getByRole('button', { name: 'Suspend account' }).click();
    await expect(page.getByText('Restore the account before you give it a role.')).toBeVisible();
    await page.getByRole('button', { name: 'Restore account' }).click();
    await page.getByLabel('Reason').fill('Came back.');
    await page.getByRole('dialog').getByRole('button', { name: 'Restore account' }).click();
    await expect(page.getByRole('button', { name: 'Give the role' })).toBeVisible();

    await page.goto(url('/admin/accounts/acc-admin', 'admin'));
    await expect(page.getByText('This is your own account')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Suspend account' })).toHaveCount(0);
  });

  test('an answered request leaves the count in the tab', async ({ page }) => {
    await page.goto(url('/admin/requests', 'admin'));
    await page.getByRole('button', { name: /Decline Quarterly/ }).click();
    await expect(page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: /Journal requests 1/ })).toBeVisible();
  });

  test('the audit is filtered by day and by person', async ({ page }) => {
    await page.goto(url('/admin/audit?actor=acc-ines', 'admin'));
    await expect(page.getByRole('button', { name: /Person: Ines Calderari/ })).toBeVisible();
    await page.getByLabel('From').fill('2026-11-01');
    await page.getByLabel('To', { exact: true }).fill('2026-11-15');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page).toHaveURL(/actor=acc-ines.*from=2026-11-01&to=2026-11-15/);
    await expect(page.getByRole('row')).toHaveCount(3);
  });

  test('others are told it is for admins', async ({ page }) => {
    await page.goto(url('/admin', 'author'));
    await expect(page.getByRole('alert')).toContainText('Only DOME admins');
  });
});

test.describe('sign-in id', () => {
  test('is shown for each login with the value a DOME admin needs', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(url('/account', 'curator'));
    await expect(page.getByText('Curator of Journal of Example Genomics')).toBeVisible();
    await page.getByRole('button', { name: 'Copy the sign-in id of ORCID' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://orcid.example.org|0000-0000-0000-0003');
  });
});
