import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ROOT } from './support/env';
import { loginAsCustomer, openGroup } from './support/helpers';

test('dashboard shows balances and the multi-currency groups', async ({ page }) => {
  await loginAsCustomer(page, 'meera');
  await expect(page.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening), Meera$/ })).toBeVisible();
  await expect(page.getByText('Net balance')).toBeVisible();
  // Group names also appear in the recent-expense links, so check the first match.
  await expect(page.getByRole('link', { name: /Goa Trip/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /NYC Conference/ }).first()).toBeVisible();
});

test('add an equal expense, then see it in the list and the activity feed', async ({ page }) => {
  await loginAsCustomer(page, 'meera');
  await openGroup(page, 'Goa Trip');

  await page.getByRole('button', { name: 'Add expense' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an expense' });
  await dialog.getByLabel('Description').fill('E2E sunset snacks');
  await dialog.getByLabel('Amount (INR)').fill('400');
  await dialog.getByRole('button', { name: 'Add expense' }).click();
  await expect(dialog).toBeHidden();

  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('E2E sunset snacks')).toBeVisible();

  await page.getByRole('tab', { name: 'Activity' }).click();
  await expect(panel.getByText(/You added/).first()).toBeVisible();
  await expect(panel.getByRole('link', { name: 'E2E sunset snacks' })).toBeVisible();
});

test('itemised expense shows its items, accepts comments and receipts', async ({ page }) => {
  await loginAsCustomer(page, 'meera');
  await openGroup(page, 'Goa Trip');
  await page.getByRole('link', { name: /Beach shack lunch/ }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Beach shack lunch' })).toBeVisible();
  await expect(page.getByText('Prawn thali')).toBeVisible();
  await expect(page.getByText('Thanks for covering this, Meera!')).toBeVisible();

  await page.getByLabel('Write a comment').fill('Receipt attached below.');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.getByText('Receipt attached below.')).toBeVisible();

  await page.locator('#receipt-upload').setInputFiles(join(ROOT, 'frontend', 'public', 'icons', 'icon-192.png'));
  await expect(page.getByText('icon-192.png')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Receipt icon-192.png' })).toBeVisible();
});

test('a member who owes money gets a UPI payment link for the payee', async ({ page }) => {
  await loginAsCustomer(page, 'rohan');
  await openGroup(page, 'Goa Trip');
  await page.getByRole('tab', { name: 'Balances' }).click();
  const pay = page.getByRole('link', { name: 'Pay via UPI' }).first();
  await expect(pay).toBeVisible();
  await expect(pay).toHaveAttribute('href', /^upi:\/\/pay\?pa=asha\.verma(%40|@)okdemo/);
});

test('a USD group converts a foreign-currency expense', async ({ page }) => {
  await loginAsCustomer(page, 'kabir');
  await openGroup(page, 'NYC Conference');
  await expect(page.getByText('USD').first()).toBeVisible();
  await page.getByRole('link', { name: /Layover dinner in Paris/ }).click();
  // €86.50 at 1.08 = $93.42
  await expect(page.getByText('$93.42').first()).toBeVisible();
  await expect(page.getByText(/EUR|€/).first()).toBeVisible();
});

test('recurring rent appears as a series and as generated expenses', async ({ page }) => {
  await loginAsCustomer(page, 'asha');
  await openGroup(page, 'Apartment 12');
  await expect(page.getByRole('tabpanel').getByText('Monthly rent').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Repeating' }).click();
  await expect(page.getByRole('tabpanel').getByText('Monthly rent')).toBeVisible();
  await expect(page.getByRole('tabpanel').getByText(/monthly/i).first()).toBeVisible();
});

test('CSV export and the printable report', async ({ page }) => {
  await loginAsCustomer(page, 'asha');
  await openGroup(page, 'Goa Trip');

  await page.getByText('Export', { exact: true }).click();
  const csvLink = page.getByRole('menuitem', { name: 'Expenses (CSV)' });
  const href = await csvLink.getAttribute('href');
  expect(href).toContain('/export?kind=expenses');
  const csv = await page.request.get(href!);
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  expect(await csv.text()).toContain('Villa booking');

  await page.getByRole('menuitem', { name: 'Printable report (PDF)' }).click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Goa Trip' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeVisible();
  await expect(page.getByText('Scuba diving')).toBeVisible();
});

test('every new tab opens light, and a reload keeps the tab’s theme choice', async ({ page, context }) => {
  await loginAsCustomer(page, 'vikram');
  await page.goto('/app/profile/appearance');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('radio', { name: 'Dark' }).check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const fresh = await context.newPage();
  await fresh.goto('/app/profile/appearance');
  await expect(fresh.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('navigating and reloading always start at the top of the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await loginAsCustomer(page, 'vikram');
  const mainTop = () => page.evaluate(() => document.getElementById('main')?.scrollTop ?? 0);

  await page.goto('/app/groups');
  await page.locator('#main').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.getByRole('link', { name: 'Dashboard' }).first().click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  // The URL changes before the new page commits, so wait for the dashboard itself.
  await expect(page.getByRole('heading', { level: 1, name: /, Vikram$/ })).toBeVisible();
  await expect.poll(mainTop).toBe(0);

  await page.locator('#main').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(mainTop).toBe(0);
});

test('a customer can export their data and turn off email reminders', async ({ page }) => {
  await loginAsCustomer(page, 'vikram');
  const exported = await page.request.get('/api/v1/account/export');
  expect(exported.status()).toBe(200);
  expect(exported.headers()['content-type']).toContain('spreadsheetml.sheet');
  expect(exported.headers()['content-disposition']).toContain('.xlsx');
  expect((await exported.body()).subarray(0, 2).toString()).toBe('PK');

  await page.goto('/app/profile/notifications');
  const reminders = page.getByRole('checkbox', { name: /payment reminder/i });
  await expect(reminders).toBeChecked();
  await reminders.uncheck();
  await expect(page.getByText('Preferences saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /payment reminder/i })).not.toBeChecked();
});
