// Shared bits for the site checks.
import { test } from '@playwright/test';

export const ACCOUNT = {
  email: process.env.TGB_TEST_EMAIL || '',
  password: process.env.TGB_TEST_PASSWORD || '',
  debugToken: process.env.TGB_APPCHECK_DEBUG_TOKEN || '',
};

/** Skip a subscriber check when the test account's secrets aren't set. */
export function needsAccount() {
  test.skip(!ACCOUNT.email || !ACCOUNT.password || !ACCOUNT.debugToken,
    'Test account secrets not set (TGB_TEST_EMAIL, TGB_TEST_PASSWORD, TGB_APPCHECK_DEBUG_TOKEN)');
}

/** A headless browser can't pass Turnstile, so App Check uses a registered
 *  debug token instead. Set before any page script runs. */
export async function useDebugToken(context) {
  await context.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, ACCOUNT.debugToken);
}

export async function signIn(page, returnTo) {
  await page.goto('/login.html?mode=signin&returnUrl=' + encodeURIComponent(returnTo));
  await page.fill('#signin-email', ACCOUNT.email);
  await page.fill('#signin-password', ACCOUNT.password);
  await page.click('#signin-btn');
  try {
    await page.waitForURL((u) => u.pathname === returnTo, { timeout: 30_000 });
  } catch (e) {
    // Say why (2026-12-22): the login page's own message, and where we ended up.
    const msg = (await page.locator('#signin-msg').textContent().catch(() => '') || '').trim();
    throw new Error('Sign-in did not return to ' + returnTo + '. Still at ' + new URL(page.url()).pathname +
      '. Login page says: ' + (msg || '(nothing)'));
  }
}
