import { expect, test } from '@playwright/test';
import { DEMO_PASSWORD, adminTotp, demoEmail, loginAsCustomer } from './support/helpers';

test('public registration has no role choice and creates a customer awaiting verification', async ({ page }) => {
  await page.goto('/register');
  await expect(page.getByLabel(/role/i)).toHaveCount(0);
  await expect(page.getByText(/admin/i)).toHaveCount(0);

  const email = `e2e-${Date.now()}@example.com`;
  await page.getByLabel('Full name').fill('E2E Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('E2eTesting123');
  await page.getByLabel('Confirm password').fill('E2eTesting123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('E2eTesting123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/app\//);
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();

  const me = await page.request.get('/api/v1/auth/me');
  expect((await me.json()).user.role).toBe('CUSTOMER');
});

test('the eye button shows and hides the password', async ({ page }) => {
  await page.goto('/login');
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('secret-value-1');
  await expect(password).toHaveAttribute('type', 'password');

  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await expect(password).toHaveValue('secret-value-1');

  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(password).toHaveAttribute('type', 'password');
});

test('landing page section links scroll without adding #section to the address', async ({ page }) => {
  await page.goto('/');
  const sections = page.getByRole('navigation', { name: 'Page sections' });
  for (const [label, id] of [
    ['Features', 'features'],
    ['For professionals', 'professionals'],
    ['How it works', 'how-it-works'],
    ['Privacy', 'privacy'],
    ['FAQ', 'faq'],
  ] as const) {
    await sections.getByRole('link', { name: label }).click();
    await expect(page.locator(`#${id}`)).toBeInViewport();
    await expect(page.locator(`#${id}`)).toBeFocused();
    expect(new URL(page.url()).hash).toBe('');
  }
  await expect(page).toHaveURL(/\/$/);
});

test('footer product links from another page open the landing section without a #section', async ({ page }) => {
  await page.goto('/privacy');
  await page.getByRole('navigation', { name: 'Product' }).getByRole('link', { name: 'FAQ' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#faq')).toBeInViewport();
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.getByRole('contentinfo')).toContainText('Made in India');
});

test('public pages open at the top after a link click or a reload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.getByRole('contentinfo').getByRole('link', { name: /privacy policy/i }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('a failed login gives a generic message', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(demoEmail('asha'));
  await page.getByLabel('Password', { exact: true }).fill('not-the-password-1');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText(/invalid email or password/i);
});

test('customers are kept out of the admin portal and its API', async ({ page }) => {
  await loginAsCustomer(page, 'asha');
  for (const path of ['/admin', '/admin/dashboard', '/admin/users', '/admin/audit-logs', '/admin/settings', '/admin/alerts']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Page not found' }), path).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Platform overview' })).toHaveCount(0);
  }

  for (const path of ['/api/v1/admin/users', '/api/v1/admin/alerts', '/api/v1/admin/dashboard', '/api/v1/admin/audit-logs']) {
    const res = await page.request.get(path);
    expect(res.status(), path).toBe(403);
  }
});

test('admins cannot open customer pages or customer data', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(demoEmail('admin'));
  await page.getByLabel('Password', { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  // The previous step's code: replay protection only accepts newer steps, and the next test logs in again.
  await page.getByLabel('Authentication code').fill(adminTotp(-1));
  await page.getByRole('button', { name: 'Verify and log in' }).click();
  await expect(page.getByRole('heading', { name: 'Platform overview' })).toBeVisible();

  for (const path of ['/app/dashboard', '/app/groups', '/app/profile', '/invite?token=x']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Page not found' }), path).toBeVisible();
  }
  for (const path of ['/api/v1/groups', '/api/v1/dashboard']) {
    expect((await page.request.get(path)).status(), path).toBe(403);
  }
});

test('admin signs in with MFA and reviews security alerts', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(demoEmail('admin'));
  await page.getByLabel('Password', { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();

  const code = page.getByLabel('Authentication code');
  await expect(code).toBeVisible();
  await code.fill(adminTotp());
  await page.getByRole('button', { name: 'Verify and log in' }).click();
  await expect(page.getByRole('heading', { name: 'Platform overview' })).toBeVisible();

  await page.getByRole('link', { name: 'Security alerts' }).click();
  await expect(page.getByRole('heading', { name: 'Security alerts' })).toBeVisible();
  await page.getByRole('button', { name: 'Check now' }).click();
  await expect(page.getByText(/no open alerts|alert/i).first()).toBeVisible();

  // Admin-only data never includes secrets.
  const users = await page.request.get('/api/v1/admin/users');
  expect(users.status()).toBe(200);
  expect(await users.text()).not.toMatch(/passwordHash|password_hash|tokenHash|mfaSecret/i);
});

test('logging out ends the session on the server', async ({ page }) => {
  await loginAsCustomer(page, 'vikram');
  await page.locator('.user-menu__trigger').click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  const me = await page.request.get('/api/v1/auth/me');
  expect(me.status()).toBe(401);
});

test('log in and create account are tabs on one page, and switching keeps the address in sync', async ({ page }) => {
  await page.goto('/login');
  const tabs = page.getByRole('tablist', { name: 'Account access' });
  await expect(tabs.getByRole('tab', { name: 'Log in' })).toHaveAttribute('aria-selected', 'true');

  await tabs.getByRole('tab', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Create account' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Email')).toHaveCount(1);

  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Log in' })).toBeFocused();
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`log in and create account fit without scrolling at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const path of ['/login', '/register']) {
      await page.goto(path);
      await expect(page.getByRole('button', { name: path === '/login' ? 'Log in' : 'Create account' })).toBeVisible();
      const overflow = await page.evaluate(() => {
        const main = document.querySelector('.auth-main')!;
        return Math.max(document.documentElement.scrollHeight - window.innerHeight, main.scrollHeight - main.clientHeight);
      });
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
}

test('footer Contact opens a contact page that shows the email without a mailto link', async ({ page }) => {
  await page.goto('/privacy');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Contact' }).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect(page.getByRole('heading', { name: "We're here to help" })).toBeVisible();
  await expect(page.getByText('support@splitkharcha.com')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy email address' })).toBeVisible();
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);

  await page.goto('/privacy');
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
});
