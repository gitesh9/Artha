# Testing Artha

| Layer | Where | Command |
|---|---|---|
| Rules & calculations (unit) | `src/test/unit/*.test.ts` | `bun run test:unit` |
| Everything in Vitest (unit, component, security, migrations) | `src/test/**` | `bun run test` |
| Speed budgets for calculations | `src/test/unit/performance.test.ts` | included above |
| Browser end-to-end on 8 device profiles (UI, flows, accessibility, overflow, load speed) | `e2e/run_e2e.py` | `bun run e2e` then `bun run e2e:cleanup` |

## Local checks (no real data, no downloads)

Both build the app with a throwaway in-memory database and drive an installed Chrome or Edge.

- `npm run test:offline`: offline reopen, page loads, saving and syncing, unreachable server.
- `npm run test:import`: uploads made-up CSV and PDF statements, including a password-protected one.
- `npm run test:advice`: Planning access control and suggestions. Reads live public fund prices.
- `npm run test:messages`: forwarded bank messages, their key, and the review list.
- `npm run test:security`: signed-out and cross-account replay of every recorded call, outside-site writes, password guessing, headers, cookies.
- `npm run test:paging`: a 3,000-entry history loads in pages; counts, tag totals and search cover all of it.
- `npm run test:load`: 100 requests (20 at a time) per read with 3,000 entries, and a flood of forwarded messages.
- `npm run test:visual`: screenshots of every page (desktop dark and light, phone) against a saved set, plus sideways-scroll checks
  down to 320px. Add `-- --update` to accept an intended change.
- `npm run perf`: timings on a simulated mid-range phone (CPU 4x slower, 150 ms per request, 3,000 entries).
  Writes `e2e/local/latest.json`; compare with `e2e/local/baseline.json`.

They leave a test build in `dist/`; run `npm run build` before serving it for anything else.

Not covered by design: live OpenRouter calls, investment API, Google sign-in.

## Devices in the browser suite
Desktop Chrome 1440px, desktop Firefox 1280px, Safari/WebKit laptop 1024px, iPad, iPhone 13 portrait and landscape (844×390), Pixel 7, Galaxy S9+ (320px).
These are browser emulations, not physical-device certification. Run a subset: `python3 e2e/run_e2e.py iphone-13 pixel-7 iphone-13-landscape`. Results: `/tmp/artha-e2e/report.json` plus screenshots.
Set `BASE_URL` to test another server, e.g. `BASE_URL=https://your-site.netlify.app bun run e2e`.

## What every private page is checked for
Waits for the page-specific heading (a loading or locked screen cannot pass), returns to the requested page after unlocking,
loads within budget, has no sideways scrolling, runs a WCAG A/AA axe scan (desktop Chrome + Pixel 7), checks no uncaught errors,
and confirms the install control does not overlap the new-user Overview heading.
Flows: create account → add tagged expense → see it in history, tag filter and Overview; signed-out redirect; wrong password error.

## Adding a test
1. **A money rule or calculation** (pure function in `src/features/<name>/service.ts`): add an `it(...)` inside the matching
   `describe` in `src/test/unit/core-rules.test.ts` (or a new `src/test/unit/<feature>.test.ts`). Use concrete values in paise:
   `expect(budgetStatus(80, 100)).toBe("warning")`. One rule per test.
2. **A component**: create `src/test/<feature>.test.tsx`, render with `@testing-library/react`, query by role/label, never by CSS.
3. **A new page**: add its path to `PAGES` and its ready-state heading to `PAGE_HEADINGS` in `e2e/run_e2e.py`; it then gets page-ready, overflow, speed and axe checks.
4. **A new user flow**: add steps to `flows()` in `e2e/run_e2e.py` using `open_private(page, url, passphrase)` (a full reload
   locks the device vault by design), labels (`page.get_by_label`) and roles, then `check(name, "what should be true", condition)`.
5. **A new device**: add an entry to `DEVICES` using any Playwright device name; add landscape viewports when needed.
6. **A speed budget**: add a case to `performance.test.ts` or tune `PERF_BUDGET_MS` (dev-mode numbers include vault unlock).

Run `bun run test` before committing; run `bun run e2e` before deploying.

## Production vs preview
Run the same suite on the live site: `BASE_URL=https://artha98.netlify.app python3 e2e/run_e2e.py`. Budgets are stricter in production
(TTFB 1.5s, FCP 3s, private page incl. unlock 8s, menu switch 2s, tap feedback 500ms). The report prints p50/p95 per metric;
failures are real — do not raise a budget to make a run pass. Production tests the deployed build, so redeploy first.
Edge cases (`edge_cases`): 404 page, short password/bad email, duplicate sign-up, wrong vault passphrase, zero/negative/empty/3-decimal
amounts, ₹9.99 crore amount, HTML injection in notes, transfer to same account, offline banner on/off.

## Verified run record — 2026-11-27

Only unverified items were rerun. Google sign-in and third-party AI/investment API calls were excluded as requested. Browser profiles below are emulations; no physical handset was used.

### Current source preview (local Vite)

| Scenario | Steps | Expected | Actual | Device / environment | Result |
|---|---|---|---|---|---|
| Private-page readiness | Create a disposable account, unlock the device vault, open each private page directly, and wait for its own heading. | The requested page appears; no loading, locked, or error screen; no sideways scroll; under the 12s development budget. | All 19 pages passed on each profile. The suite now detects locked-shell screens instead of counting them as loaded pages. | Desktop Chromium, iPhone 13 portrait, Galaxy S9+ 320px, iPad (gen 7), and iPhone 13 landscape 844×390. | PASS — 536/536 checks across recorded runs. |
| First-entry flow | Create an account, add an account, log a tagged hospital expense, then find it in history, tag filter, and Overview. | One saved entry appears in each view with its amount and tag. | Passed in each E2E run; temporary test accounts were removed. | Same source-preview profiles. | PASS |
| Input and resilience edges | Try invalid amounts, duplicate sign-up, wrong vault passphrase, hostile note text, same-account transfer, offline/reconnect, and a missing page. | Reject invalid values safely; never execute note markup; preserve offline state; show a friendly missing page. | All edge checks passed in completed runs. | Same source-preview profiles. | PASS |
| Install-control overlap | Open the empty Overview and compare the install button and first-use heading bounds. | The button stays outside page content at every tested size. | No overlap after moving the button into a normal header row; no sideways overflow was recorded. | Desktop, phone, 320px phone, tablet, and landscape source preview. | PASS |
| Interaction speed | Tap Add entry and measure the first dialog; measure client-side menu navigation. | Visible response within 500ms for the dialog and 2–3s for navigation. | Dialog maximum 147ms across mobile profiles; desktop in-app navigation maximum 85ms. | Source preview, Playwright browser profiles. | PASS |
| Automated accessibility | Run axe WCAG A/AA checks on each private page. | No tagged violations. | Desktop Chromium checks passed; this is not manual screen-reader testing or WCAG certification. | Source preview, desktop Chromium. | PASS |
| Unit and security rules | Run the complete Vitest suite after changes. | All rule, security, migration, offline, retry, and performance tests pass. | 197 tests in 29 files passed. | Local test environment. | PASS |

### Live production (`https://artha98.netlify.app`)

| Scenario | Steps | Expected | Actual | Device / environment | Result |
|---|---|---|---|---|---|
| Strict mobile regression | Create a disposable account, unlock, visit all 19 pages, run the entry flow and edge cases, and inspect the empty Overview. | Correct page content, no overlap, no uncaught errors, and each page-ready load under 8s. | Warm rerun: 111/112 checks passed. All page, flow, edge, error, and speed checks passed; the old floating install button still overlapped the Overview heading. | iPhone 13 WebKit emulation, live Netlify production. | FAIL — one confirmed layout issue; source fix is verified locally but production needs the latest deployment. |
| First-run timing recheck | Repeat the strict mobile run after its first pass. | Identify whether slow routes recur; keep the 8s budget unchanged. | First run measured Insights at 10.12s and Split expenses at 9.79s and logged three access-control errors. Warm rerun measured p50 3.50s / max 5.90s; neither slow route nor error recurred. | iPhone 13 WebKit emulation, live Netlify production. | PASS after warm-up; first-run slowness is recorded, not hidden. |

The production install overlap is fixed in source and passes five local layout profiles. It cannot be marked fixed on production until Netlify serves this change and the live mobile check is repeated. Earlier 328/328 production results used a weaker page-ready check; the suite now waits for each route's own heading.

### Hosted preview and limitations

- The previous hosted-preview baseline was 221/221 checks on desktop Chromium and iPhone 13. It was not repeated because that baseline was already recorded.
- The current hosted preview redirected to the Lovable editor login before reaching Artha. This self-hosted app has no Lovable sign-in session to use, so authenticated checks there were blocked; source-preview tests above ran against the updated local app instead.
- Manual screen-reader review, Google sign-in, and live third-party AI/investment calls remain untested by design or unavailable prerequisites.
