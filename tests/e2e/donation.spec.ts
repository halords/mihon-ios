import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });

test('guests see the donation sheet once per local day', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (text: string) => sessionStorage.setItem('copied', text),
    } });
  });
  await page.route('**/api/account?action=status', route => route.fulfill({ json: { configured: true, user: null } }));
  await page.clock.setFixedTime(new Date(2026, 5, 1, 23, 59));
  await page.goto('/#/account');
  const dialog = page.getByRole('dialog', { name: /App Store/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Copy email' }).click();
  await expect(dialog.getByText('Email copied')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe('haroldjamora08@gmail.com');
  await expect(dialog.getByRole('link', { name: 'Open PayPal' })).toHaveAttribute('href',
    'https://www.paypal.com/myaccount/transfer/');
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await expect(dialog).toBeHidden();
  await page.clock.setFixedTime(new Date(2026, 5, 2, 0, 1));
  await page.reload();
  await expect(dialog).toBeVisible();
});

test('account profiles stay exempt through sign-out and reload', async ({ page }) => {
  const user = { id: 'member', email: 'member@example.com' };
  let signedIn = true;
  await page.route('**/api/account?*', route => {
    const action = new URL(route.request().url()).searchParams.get('action');
    if (action === 'logout') signedIn = false;
    return route.fulfill({ json: { configured: true, user: signedIn ? user : null, changes: [], cursor: 0 } });
  });
  await page.goto('/#/account');
  await expect(page.getByText(user.email)).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Welcome back')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('mihon-donation-shown'))).toBeNull();
  await expect(page.getByRole('dialog')).toBeHidden();
});
