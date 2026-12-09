// Write for us, the Contributors page and the article cleaner (added 2026-12-09).
import { test, expect } from '@playwright/test';
import { needsAccount, useDebugToken, signIn } from './helpers.mjs';

test('contributors: opens (not the fallback screen) and shows the heading', async ({ page }) => {
  await page.goto('/contributors/');
  // A page missing from featureGates is sent to /comingsoon.html, the failure
  // first seen on 9 Dec. The body stays hidden until the access check passes,
  // so wait for it to show, then make sure we are still on /contributors/.
  await expect(page.locator('body')).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/contributors\/$/);
  await expect(page.locator('h1')).toHaveText('Contributors');
  await expect(page.locator('a[href="/submit.html"]').first()).toBeVisible();
});

test('write for us, signed out: the sign-in prompt, pointing back to the page', async ({ page }) => {
  await page.goto('/submit.html');
  await expect(page.locator('body')).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/submit\.html$/);
  await expect(page).toHaveTitle(/Write for us/);
  await expect(page.locator('#authSignedOut')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#submitModules')).toBeHidden();
  const href = await page.locator('#authSignInBtn').getAttribute('href');
  expect(href).toContain('returnUrl=' + encodeURIComponent('/submit.html'));
});

test('article cleaner: purify.min.js is served and works', async ({ page }) => {
  const res = await page.request.get('/purify.min.js');
  expect(res.ok()).toBeTruthy();
  expect(await res.text()).toContain('DOMPurify');
  // The library actually strips an event handler.
  await page.goto('/');
  await page.addScriptTag({ url: '/purify.min.js' });
  const out = await page.evaluate(() => window.DOMPurify.sanitize('<p>ok</p><img src="x" onerror="alert(1)">'));
  expect(out).toContain('<p>ok</p>');
  expect(out).not.toContain('onerror');
});

test.describe('signed in', () => {
  test.beforeEach(async ({ context }) => {
    needsAccount();
    await useDebugToken(context);
  });

  test('write for us: both forms, the 30-Googly counter and the Grass Bank name credit', async ({ page }) => {
    await signIn(page, '/submit.html');
    await expect(page.locator('#submitModules')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#pitchCard')).toBeVisible();
    await expect(page.locator('#googliesCard')).toBeVisible();
    await expect(page.locator('#googlyCount')).toContainText('of 30 ready');
    // Email comes from the account and cannot be edited.
    await expect(page.locator('#pitchEmail')).toHaveJSProperty('readOnly', true);
    // The credit choice settles: the account's Grass Bank name is shown, or,
    // for an account without one, the real-name option is chosen instead.
    await expect.poll(async () => {
      const name = await page.locator('#creditGbName').textContent();
      const real = await page.locator('input[name="quizCredit"][value="name"]').isChecked();
      return /^\(\w+\)$/.test(name || '') || real;
    }, { timeout: 20_000 }).toBe(true);
    // Nothing is sent: these checks never submit, so they leave no test data.
  });
});
