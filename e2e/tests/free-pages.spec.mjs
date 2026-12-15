// Free pages: no account needed.
import { test, expect } from '@playwright/test';

test('homepage: Most Read lists up to eight articles', async ({ page }) => {
  await page.goto('/');
  // Only articles read this week, up to eight, no fillers (2026-12-12). The
  // site always has readers, so expect at least one.
  const box = page.locator('.sidebar-section').filter({ hasText: 'Most Read' });
  await expect(box.locator('.sidebar-item').first()).toBeVisible();
  const n = await box.locator('.sidebar-item').count();
  expect(n).toBeGreaterThanOrEqual(1);
  expect(n).toBeLessThanOrEqual(8);
  const links = await box.locator('.sidebar-item a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  links.forEach((h) => expect(h).toMatch(/^\/a\/[^/]+\/$/));
});

test('scorecard: innings named per side, batters in batting order (Christchurch 2026)', async ({ page }) => {
  await page.goto('/scorecard/2649-2026-new-zealand-v-india-christchurch/');
  // textContent, not innerText: the card may be styled in capitals or kept
  // hidden until the reader's access is checked; the words are what matter.
  const text = (await page.locator('body').textContent()).replace(/\s+/g, ' ');
  const heads = [...text.matchAll(/(New Zealand|India) · (\d\w\w) innings/g)].map((m) => `${m[1]} ${m[2]}`);
  expect(heads.slice(0, 4)).toEqual(['New Zealand 1st', 'India 1st', 'New Zealand 2nd', 'India 2nd']);
  // India's 1st innings opens with Jaiswal, not Bumrah (the 3 Dec bug).
  const india = text.slice(text.search(/India · 1st innings/));
  const block = india.slice(0, india.search(/Extras/i));
  expect(block.indexOf('Jaiswal')).toBeGreaterThan(-1);
  expect(block.indexOf('Jaiswal')).toBeLessThan(block.indexOf('Bumrah'));
});

test('subscribe, signed out: the account prompt appears right under the Subscribe button', async ({ page }) => {
  await page.goto('/subscribe.html');
  const btn = page.locator('#subscribe-btn');
  await expect(btn).toBeEnabled({ timeout: 30_000 });   // waits for the prices to load
  await btn.click();
  const prompt = page.locator('#signin-prompt');
  await expect(prompt).toBeVisible();
  // The page smooth-scrolls the prompt into view, so two separate
  // boundingBox() calls can land either side of the scroll. Wait for the
  // scroll to settle, then measure both boxes in one go.
  await expect.poll(async () => {
    const a = await page.evaluate(() => scrollY);
    await page.waitForTimeout(150);
    return a === await page.evaluate(() => scrollY);
  }).toBe(true);
  const { b, p } = await page.evaluate(() => {
    const r = id => { const x = document.getElementById(id).getBoundingClientRect(); return { y: x.top, height: x.height }; };
    return { b: r('subscribe-btn'), p: r('signin-prompt') };
  });
  expect(p.y).toBeGreaterThanOrEqual(b.y + b.height - 1);
  expect(p.y - (b.y + b.height)).toBeLessThan(60);
});
