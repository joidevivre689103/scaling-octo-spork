// Subscriber tools, signed in as the test account. Skipped if its secrets aren't set.
import { test, expect } from '@playwright/test';
import { needsAccount, useDebugToken, signIn } from './helpers.mjs';

test.beforeEach(async ({ context }) => {
  needsAccount();
  await useDebugToken(context);
});

test('simulation: cross-era run in England, every bar numbered, result kept after reload', async ({ page }) => {
  let simCalls = 0;
  page.on('request', (r) => { if (/simulateMatch/i.test(r.url()) && r.method() === 'POST') simCalls++; });

  await signIn(page, '/simulations.html');
  await expect(page.locator('#dataLoadingOverlay')).toBeHidden({ timeout: 60_000 });
  await page.click('.flow-tab[data-flow="cross-era"]');
  await page.selectOption('#venueSelect2', 'England');
  await page.click('#runBtn2');

  await expect(page.locator('#resultsSection')).toHaveClass(/visible/, { timeout: 60_000 });
  for (const id of ['barA', 'barD', 'barB']) {
    await expect(page.locator(`#${id} span`)).toHaveText(/^\d{1,3}%$/);
  }
  await expect(page.locator('#diffHome')).toContainText('in England');
  const first = await page.locator('#barA span').innerText();
  expect(simCalls).toBe(1);

  // Comes back after a reload without another run (2026-12-09).
  await page.goto('/simulations.html');
  await expect(page.locator('#resultsSection')).toHaveClass(/visible/, { timeout: 60_000 });
  await expect(page.locator('#barA span')).toHaveText(first);
  expect(simCalls).toBe(1);
});

test('stats: the batting page loads its table', async ({ page }) => {
  await signIn(page, '/batting.html');
  await expect(page.locator('#tBody tr').nth(9)).toBeVisible({ timeout: 60_000 });
});
