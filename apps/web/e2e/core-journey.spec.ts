import { expect, test } from '@playwright/test';

test.describe('AI Trading Platform Core Web Journey', () => {
  test('renders Market Overview with live ticker and navigation', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Market Overview' })).toBeVisible();
    await expect(page.getByText('AI Trading Desk')).toBeVisible();
  });

  test('signs in, views AI Trade Desk, and calculates CapitalGuard position size', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('demo@aitrading.in');
    await page.getByLabel('Password').fill('Demo@1234');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL('**/');

    await page.goto('/trade-desk');
    await expect(page.getByRole('heading', { name: 'AI Trade Desk' })).toBeVisible();

    await page.goto('/capital-guard');
    await expect(
      page.getByRole('heading', { name: 'CapitalGuard — Position Size & Risk Calculator' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Calculate Position Size' }).click();
    await expect(page.getByText('Recommended Quantity:')).toBeVisible();
  });

  test('signs in with demo user and visits private Watchlists page', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('demo@aitrading.in');
    await page.getByLabel('Password').fill('Demo@1234');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/');
    await page.goto('/watchlists');
    await expect(page.getByRole('heading', { name: 'Watchlists' })).toBeVisible();
    await expect(page.getByText('Sign in required for your personal workspace')).not.toBeVisible();
  });
});
