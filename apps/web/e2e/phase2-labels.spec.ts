import { expect, test, type Page } from '@playwright/test';

// Phase 2 Task 7: labels and unavailable states. API responses are mocked so the UI contract is pinned
// without depending on Yahoo or on a seeded database.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
};

async function mockApi(page: Page, routes: Array<{ pattern: string; body: unknown }>) {
  for (const { pattern, body } of routes) {
    await page.route(pattern, (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: CORS });
      }
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    });
  }
}

const presetList = {
  data: [
    { id: 'breakout', name: 'Breakout', group: 'SIGNAL', tier: 'FREE', description: 'Close above the 20-day high', stockCount: 20, locked: false, available: true },
    { id: 'multibagger', name: 'Multibagger', group: 'GROWTH', tier: 'ONE', description: 'Growth screen', stockCount: 20, locked: false, available: false, reason: 'FUNDAMENTALS_NOT_CONNECTED' },
  ],
};

const breakoutRun = {
  data: {
    screener: presetList.data[0],
    freshness: 'HISTORICAL',
    label: 'DEVELOPMENT',
    source: 'YAHOO_DEV',
    asOf: '2026-12-26T00:00:00.000Z',
    skipped: 2,
    results: [{ symbol: 'RELIANCE', lastPrice: 2500, changePercent: 1.2, metric: 'Close 2500 > 20d high 2480', rsi14: 60 }],
  },
};

test.describe('Phase 2 labels and unavailable states', () => {
  test('a fundamentals screener shows its unavailable reason and no stock count', async ({ page }) => {
    await mockApi(page, [{ pattern: '**/api/v1/scanners/presets', body: presetList }]);
    await page.goto('/screeners');

    await expect(page.getByText('Fundamentals data is not connected')).toBeVisible();
    // Only the DAILY preset advertises a count; the unavailable one shows no number.
    await expect(page.getByText('20 stocks')).toHaveCount(1);
  });

  test('a daily screener run shows its source, freshness and label, and how many symbols were skipped', async ({ page }) => {
    await mockApi(page, [
      { pattern: '**/api/v1/scanners/presets', body: presetList },
      { pattern: '**/api/v1/scanners/presets/breakout/run', body: breakoutRun },
    ]);
    await page.goto('/screeners');
    await page.getByRole('button', { name: /Breakout/ }).click();

    await expect(page.getByText('YAHOO_DEV')).toBeVisible();
    await expect(page.getByText('HISTORICAL').first()).toBeVisible();
    await expect(page.getByText('DEVELOPMENT').first()).toBeVisible();
    await expect(page.getByText(/2 skipped/)).toBeVisible();
  });

  test('a scanner run is labelled SIMULATED', async ({ page }) => {
    const scanner = { id: 's1', name: 'Momentum', universe: 'NSE', operator: 'AND', conditions: [], version: 1, createdAt: '2026-12-26T00:00:00.000Z' };
    const run = {
      data: {
        id: 'r1',
        scannerId: 's1',
        status: 'COMPLETED',
        freshness: 'SIMULATED',
        label: 'SIMULATED',
        source: 'CURATED_SNAPSHOT',
        executedAt: '2026-12-26T00:00:00.000Z',
        results: [{ symbol: 'RELIANCE', lastPrice: 2500, changePercent: 1.2, rsi14: 60, volumeRatio: 1.4 }],
      },
    };
    await mockApi(page, [
      { pattern: '**/api/v1/scanners', body: { data: [scanner] } },
      { pattern: '**/api/v1/scanners/s1/run', body: run },
    ]);
    await page.goto('/scanners');
    await page.getByRole('button', { name: 'Run Scan' }).click();

    await expect(page.getByText('SIMULATED', { exact: true })).toBeVisible();
  });
});
