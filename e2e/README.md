# Site checks (browser tests of the live site)

Playwright opens thegrassbank.com in a real Chrome, clicks through it the way a
reader would and checks what appears. Added 2026-12-09.

**When they run** (`.github/workflows/site-checks.yml`): after every deploy of the
site (when *pages build and deployment* finishes), every night, and from the Actions
tab (*Site checks → Run workflow*). A failed run shows a red ✗ and GitHub emails you;
its screenshots and trace are attached to the run as *site-checks-report*.

**What they check**
- `tests/free-pages.spec.mjs` — no account: homepage Most Read; the Christchurch
  scorecard's innings names and batting order; the Subscribe account prompt sits
  under the button.
- `tests/subscriber.spec.mjs` — signed in as the test account: a cross-era
  simulation in England (each bar numbered, *Home effect* says England, the result
  comes back after a reload without a second run); the batting page loads.

**Secrets** (repo Settings → Secrets and variables → Actions): `TGB_TEST_EMAIL`,
`TGB_TEST_PASSWORD`, `TGB_APPCHECK_DEBUG_TOKEN`. Without them the subscriber checks
are skipped, not failed. The test account has complimentary access. The debug token
is registered in Firebase Console → App Check → Apps → Manage debug tokens; it lets
a headless browser past App Check, so keep it only in the secret and revoke it there
if it ever leaks.

Each nightly run uses one simulation run on the test account (limit 20 an hour).

**Run locally:** `cd e2e && npm install && npx playwright install chromium && npx playwright test`.
