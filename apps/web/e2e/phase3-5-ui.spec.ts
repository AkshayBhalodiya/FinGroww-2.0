import { expect, test } from '@playwright/test';

test.describe('Phase 3-5 Web UI', () => {
  test('login page includes 2FA / recovery code input', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel('2FA / Recovery Code (if enabled)')).toBeVisible();
  });

  test('authenticated user can access account security, paper trading controls, support, and admin', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('demo@aitrading.in');
    await page.getByLabel('Password').fill('Demo@1234');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL('**/');

    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Security & MFA' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Active sessions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Login history' })).toBeVisible();

    await page.goto('/paper-trading');
    await expect(page.getByRole('heading', { name: 'Paper Trading' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reconcile ledger' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export trades (CSV)' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ledger & fills' })).toBeVisible();

    await page.goto('/support');
    await expect(page.getByRole('heading', { name: 'Support Desk' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'My tickets' })).toBeVisible();

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Feature Flags' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Two-Person Approvals (Super Admin)' })).toBeVisible();
  });
});
