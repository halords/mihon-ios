import { test, expect } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

test('counts guest visits once and opens stats from the owner menu', async ({ page }) => {
  let owner = false;
  let donations = { goal: 20000, raised: 0 };
  const visits: unknown[] = [];
  await page.route('**/api/account?*', route => {
    const action = new URL(route.request().url()).searchParams.get('action');
    if (action === 'visit') visits.push(route.request().postDataJSON());
    if (action === 'donations') {
      donations = route.request().postDataJSON();
      return route.fulfill({ json: donations });
    }
    if (action === 'stats') return route.fulfill({ json: {
      total: 123, today: 3, week: 20, month: 65, standalone: 14, newWeek: 9, accounts: 1, since: '2026-01-01',
    } });
    return route.fulfill({ json: { configured: true, donations, user: owner ? { id: 'owner', email: 'owner', canViewStats: true } : null, changes: [], cursor: 0 } });
  });
  await page.goto('/#/more');
  await page.waitForFunction(() => !!localStorage.getItem('mihon-usage-web'));
  expect(visits).toEqual([{ browser: expect.stringMatching(/^[a-f0-9]{32}$/), standalone: false }]);
  await expect(page.getByText('PWA stats')).toBeHidden();
  await expect(page.getByText('Update donations')).toBeHidden();
  await page.getByText('Donate', { exact: true }).click();
  await expect(page.getByText('$0 raised toward our $200 USD goal')).toBeVisible();
  await page.getByText('Not now').click();
  await page.goto('/#/account');
  await page.reload();
  await expect(page.getByText('Welcome back')).toBeVisible();
  owner = true;
  await page.goto('/#/more');
  await page.reload();
  await page.getByText('Update donations').click();
  await page.getByLabel('Fundraising goal (USD)').fill('250');
  await page.getByLabel('Total raised (USD)').fill('12.99');
  await page.getByText('Save changes').click();
  await page.getByText('Donate', { exact: true }).click();
  await expect(page.getByText('$12.99 raised toward our $250 USD goal')).toBeVisible();
  await page.getByText('Not now').click();
  await page.getByText('PWA stats').click();
  await expect(page.getByText('123')).toBeVisible();
  await expect(page.getByText(/14 of 65/)).toBeVisible();
  await page.goto('/#/account');
  await page.getByRole('button', { name: 'Update donations' }).click();
  await expect(page.getByLabel('Total raised (USD)')).toHaveValue('12.99');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByText('View PWA stats').click();
  await expect(page.getByText('123')).toBeVisible();
  expect(visits).toHaveLength(1);
});
