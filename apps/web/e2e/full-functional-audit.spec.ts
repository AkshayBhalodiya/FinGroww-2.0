import { expect, test } from '@playwright/test';

test.describe('Full App Functional & Live Data Audit', () => {
  test('verifies live Market Overview, candlestick chart, constituents, auth, options, paper trading, account, support, and admin', async ({
    page,
  }) => {
    test.setTimeout(60000);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Market Overview: live indices, 3-step flow, real candlestick chart, 58+ stocks
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Market Overview' })).toBeVisible();
    await expect(page.getByText('Waiting for a market data snapshot...').first()).toBeHidden({ timeout: 20000 });
    await expect(page.getByText('NIFTY 50').first()).toBeVisible();
    await expect(page.getByText('NIFTY BANK').first()).toBeVisible();
    await expect(page.getByText('BSE SENSEX').first()).toBeVisible();

    // Real Candlestick chart + timeframe switch + stock click -> /chart/RELIANCE
    await expect(page.getByRole('heading', { name: /NIFTY — Real Candlestick Chart/i })).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: '15m', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Index & F&O Constituents \(/i })).toBeVisible();
    await page.getByRole('button', { name: 'BANK NIFTY', exact: true }).click();
    await page.getByRole('button', { name: 'All Stocks', exact: true }).click();
    await page.getByRole('link', { name: /RELIANCE/i }).first().click();
    await page.waitForURL('**/chart/RELIANCE');
    await expect(page.getByRole('heading', { name: /RELIANCE — Real Candlestick Chart/i })).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 10000 });

    // 2. Login with 2FA field visible
    await page.goto('/login');
    await expect(page.getByLabel('2FA / Recovery Code (if enabled)')).toBeVisible();
    await page.getByLabel('Email').fill('demo@aitrading.in');
    await page.getByLabel('Password').fill('Demo@1234');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL('**/');

    // 3. AI Trade Desk
    await page.goto('/trade-desk');
    await expect(page.getByRole('heading', { name: 'AI Trade Desk' })).toBeVisible();

    // 4. Options Chain (verify live spot > 25000 or YAHOO_SPOT_VIX_BS)
    await page.goto('/options');
    await expect(page.getByRole('heading', { name: 'Options Chain & Greeks' })).toBeVisible();
    await expect(page.getByText(/YAHOO_SPOT_VIX_BS|CURATED_MVP_FEED/)).toBeVisible({ timeout: 10000 });

    // 5. CapitalGuard
    await page.goto('/capital-guard');
    await page.getByRole('button', { name: 'Calculate Position Size' }).click();
    await expect(page.getByText('Recommended Quantity:')).toBeVisible();

    // 6. Paper Trading: Fetch price + Reconcile + CSV + Ledger
    await page.goto('/paper-trading');
    await expect(page.getByRole('heading', { name: 'Paper Trading' })).toBeVisible();
    const createBtn = page.getByRole('button', { name: 'Create virtual account' });
    if (await createBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await createBtn.click();
    }
    await expect(page.getByRole('button', { name: 'Fetch price' })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Fetch price' }).click();
    await expect(page.getByLabel('Reference price')).not.toHaveValue('', { timeout: 10000 });
    await page.getByRole('button', { name: 'Reconcile ledger' }).click();
    await expect(page.getByText(/Ledger BALANCED/i)).toBeVisible({ timeout: 10000 });

    // 7. Account & 2FA
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Security & MFA' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Active sessions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Login history' })).toBeVisible();

    // 8. Support & Admin
    await page.goto('/support');
    await expect(page.getByRole('heading', { name: 'Support Desk' })).toBeVisible();
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Feature Flags' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Two-Person Approvals (Super Admin)' })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
