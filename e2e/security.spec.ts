import { expect, test } from '@playwright/test';
import { DEMO_PASSWORD, demoEmail, loginAsCustomer, openGroup, totp } from './support/helpers';

test('recording the same cash repayment twice is flagged before it is saved', async ({ page }) => {
  // The seed already has Meera's ₹500 cash repayment to Asha awaiting confirmation.
  await loginAsCustomer(page, 'meera');
  await openGroup(page, 'Goa Trip');
  await page.getByRole('button', { name: 'Record repayment' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Paid to').selectOption({ label: 'Asha Verma' });
  await dialog.getByLabel(/^Amount/).fill('500');
  await dialog.getByLabel('Paid with').selectOption('CASH');
  await expect(dialog.getByLabel(/transaction ID|reference/i)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Record repayment' }).click();

  await expect(dialog.getByText('Check before recording')).toBeVisible();
  await expect(dialog.getByText(/already recorded ₹500\.00 from you to Asha/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Record anyway' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('a repayment recorded by the payer waits for the recipient to confirm it', async ({ page }) => {
  // The seed has Meera's cash repayment to Asha awaiting confirmation.
  await loginAsCustomer(page, 'asha');
  await openGroup(page, 'Goa Trip');
  await expect(page.getByText('Someone recorded paying you.')).toBeVisible();
  await page.getByRole('button', { name: 'Review' }).click();

  const panel = page.getByRole('tabpanel');
  const row = panel.getByRole('listitem').filter({ hasText: 'Handed over at the airport' });
  await expect(row.getByText('Awaiting Asha')).toBeVisible();
  await expect(row.getByText(/paid Asha Verma in cash/)).toBeVisible();
  await row.getByRole('button', { name: 'Confirm' }).click();
  const confirmDialog = page.getByRole('dialog', { name: 'Confirm you received it?' });
  await expect(confirmDialog.getByText(/can’t be undone/)).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Yes, I received it' }).click();
  await expect(row.getByText('Awaiting Asha')).toBeHidden();
  await expect(row.getByRole('button', { name: 'Confirm' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Repayments', exact: true })).toBeVisible();
});

test('a customer turns on two-step verification and can log in with a recovery code', async ({ page }) => {
  await loginAsCustomer(page, 'vikram');
  await page.goto('/app/security/sessions');
  await page.getByLabel('Confirm your password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Set up two-step verification' }).click();

  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  const secret = (await page.locator('.mfa-setup__secret').innerText()).replace(/\s/g, '');
  await page.getByLabel('Code from the app').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();

  const codes = page.getByRole('list', { name: 'Recovery codes' }).locator('code');
  await expect(codes).toHaveCount(10);
  const recoveryCode = await codes.first().innerText();
  await page.getByRole('button', { name: 'I’ve saved them' }).click();
  await expect(page.getByText('10 of 10 recovery codes left.')).toBeVisible();

  await page.locator('.user-menu__trigger').click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel('Email').fill(demoEmail('vikram'));
  await page.getByLabel('Password', { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByLabel('Authentication code')).toBeVisible();
  await page.getByRole('button', { name: /Use a recovery code/ }).click();
  await page.getByLabel('Recovery code').fill(recoveryCode);
  await page.getByRole('button', { name: 'Verify and log in' }).click();
  // Logging out from this page set ?next=, so sign-in returns here.
  await expect(page).toHaveURL(/\/app\/security\/sessions$/);
  await expect(page.getByText('9 of 10 recovery codes left.')).toBeVisible();
});
