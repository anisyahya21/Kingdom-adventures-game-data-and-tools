# Kingdom Adventurers migration rehearsal

22 December 2026 · Local application `ec3ef44e` · Extended tests `991ddf34` · Previous public build `5dbc3799`

**Ready for an approved, staged media preview. Keep the public site where it is until that preview passes.** All changes and rehearsal servers are local. The first release keeps HTML, routing, CSS, executable code, API requests, account cookies and all fallback files on the current site. The extra host serves public images and game data. No domain, DNS, player account or profile transfer is required.

The [machine-readable results](migration-readiness-20261222.json) identify the exact inputs, measurements, limitations and failed check that was corrected and repeated. They exclude provider credentials, account usage and deployment IDs.

## What could go wrong

| Failure | Expected player impact in the first phase | Evidence or action |
| --- | --- | --- |
| New file host fails or hangs | Images and data can be late. Search and navigation remain available. | In the local stalled-host tests the home page initialized in 0.46–0.99 seconds, stayed in the same document, and Search worked in all three engines. Stalled media can take about ten seconds to retry. Check the real host before promotion. |
| A tab stays open during the switch | A later tool could ask for a file from the previous build. | The tested bridge retains 179 modules, reusing 43 and adding 136. Five rewrite rules cover 4,465 previous static paths. A tab on the old build could open Jobs and World Map after the change without a reload. |
| The site needs to be rolled back | A new tab may refresh once when loading an unavailable tool. Unsaved form edits can be lost. | The reverse rehearsal recovered Jobs with one reload. A synthetic sign-in cookie and saved local data survived in all engines. Persistent download failures offer an explicit retry. |
| Bad HTML, routing or primary host outage | Potentially site-wide. The media host cannot replace the primary website. | Keep the prior production deployment available for reassignment. Test a real preview, its rewrites and the actual rollback controls first. |
| Render or the account database stops responding | Login, cloud saves, shared edits, reminders and some tools can pause. | Public browsing, map rendering and local copies survived injected 503 and hanging API responses. The local API recovered sessions and refused stale writes. A real suspended database or a cold service can still make account operations unavailable. |
| Analytics storage slows or the optional queue stops | Reports lag. A prolonged independent database outage can lose new events. | Isolated PostgreSQL and a local Worker delivered 640 events and drained to zero. A lost acknowledgement and retries preserved counts. Keep collection off the critical page-loading path. |

A small, deliberate set of failures cannot establish the probability of a real outage. The recommendation is to reduce the scope of each switch and preserve a route back. The optional full split required a reload and about 6.4–6.95 seconds on a completely unresponsive host. Leave it disabled.

## What passed locally

- All 113 routes in Chrome, Firefox and Playwright WebKit across two delivery modes, for 678 checks. WebKit ran on Windows. The tests do not represent a physical iPhone.
- All 81 interaction and fault cases, 45 expired-file and preview cases, three first-switch and rollback rehearsals and six combat replays. The replays used 27 units and exercised pause, play, step and seek.
- Four lists loaded additional batches while scrolling. The keyboard fallback worked when IntersectionObserver was unavailable. The 100-tile rewards grid retained its size, rendered all 87 portraits, opened details and restored focus.
- All 106 public pages rendered. All 132 search checks passed across 106 sitemap destinations. Rewriting 116 HTML documents preserved their search metadata. Local routing cannot certify provider redirects or indexing.
- The production build and type checks passed. All 4,818 immutable files matched a separate build using the production hosting environment variables on this PC. Wrangler's local Pages handler returned the correct bytes, response headers, missing-file responses and old-client archive. All eight release command checks passed on a disposable copy.
- All 8,454 PNG checks passed. Restoring missing final checksums fixed portraits that were blank on WebKit. All 47 extracted image regions matched the source, covering 4,410,127 pixels. All 181 map sprite payloads preserved their source image content. On the first World Builder frame 1,431 pixels differed by one channel step, with alpha intact. The other sampled views matched.
- Sixteen local API scenarios, including 31 existing account and admin checks, used temporary databases and outbound service substitutes. They exercised profile conflicts, two database failures, reminder overlap, dashboard counts, exclusion rules, replay and recovery, and saving and reverting one equipment icon while preserving the other 517 aliases. The suite made zero external requests. The earlier supporting checks included 22 suites plus job permissions for 34 jobs at six ranks.
- The setup found and corrected a stale WebKit module cache, redundant preload requests on a failed script host, image decoding errors and an early focus assertion. The focus check now waits for the scheduled close event and still requires the exact tile. All 27 WebKit outage and interaction cases passed when repeated.

Browser and capacity runs used loopback servers. Earlier preparation used a small number of public reads for reference data and comparison with current production files. Final prerendering used offline data. The build still reports existing large-chunk and source-map warnings. They did not prevent the build or the browser runs.

## What players can feel

The repeated comparisons below isolate individual changes. Each row used the same readiness test before and after the change. Chrome ran at 390 by 844 with sixfold CPU throttling. Page loads used 120 ms of simulated latency and about 8 Mbps down on local HTTP/1.1 with gzip. GPU, memory, mobile radio, real advertising or third-party requests and geographic latency are outside this model.

| Measurement | Before | After | Evidence |
| --- | ---: | ---: | --- |
| World Map terrain visible | 9.18 s | 3.74 s | 3 paired loads, 209 to 29 requests |
| Weekly Conquest terrain visible | 10.29 s | 4.80 s | 3 paired loads, 230 to 52 requests |
| World Builder terrain visible | 9.60 s | 3.95 s | 3 paired loads, 237 to 57 requests |
| Monsters ready | 8.22 s | 4.61 s | 4 paired loads |
| Map drag to foreground redraw and next frame | 479 ms | 52 ms | 36 moves per version, 15 matching frame captures |

The final candidate also passed 20 isolated cold-load smoke checks and 12 more drag updates. The drag median was 35 ms with all five reference frames matching. Moving files to a separate host had mixed timing effects. The main player gains came from reducing downloads and rendering work. No blanket preload was introduced.

## Capacity with free allowances

In a fresh mobile Chrome context the same 11 page appearances covered Home, Jobs, the Archer preview and full page, Back, World Map, Eggs and Monsters. A fresh desktop context followed the same steps. These are individual scripted visits without tracking. Byte totals cover compressed file bodies. They exclude protocol overhead and live API payloads.

| Mobile visit | Requests to the current host | Requests to the extra host | Total file download |
| --- | ---: | ---: | ---: |
| Reconstructed previous application | 326 | 0 | 10.56 MB |
| Optimized application on the current host | 172 | 0 | 3.93 MB |
| Optimized application with media moved | 76 | 96 | 3.94 MB |
| Optional full split | 4 | 168 | 3.94 MB |

For broader planning the browser made 180 pairs of fresh and cached page visits, covering 30 routes, two devices and three configurations. The calculation uses the reference route mix, 65% mobile, a 5 kB API response assumption, two additional tracking calls per view and a 20% reserve. Vercel requests bind first in these examples. The estimates use the entire free allowance before other projects, bots or previous use.

| Scenario | 17.3% cold visits | 35% cold visits | Every visit cold |
| --- | ---: | ---: | ---: |
| Optimized current host | 57,727 | 34,955 | 14,275 |
| Media moved | 84,343 | 56,984 | 26,006 |
| Optional full split | 153,532 | 148,395 | 132,156 |

The unit is modeled page views per 30 days. Remaining usage and concurrent player limits require separate measurements. Repeated direct visits and multi-tool sessions have different cache behavior. Separate reporting quotas can pause measurement before hosting reaches its limit. Check actual remaining usage and reserve space for other projects before relying on these numbers.

## Order of operations after approval

1. **Check the release identity.** Confirm the active production alias, last known-good Vercel deployment, Render version, deploy permissions and current free usage. Check for automatic deployments on the main branch. Do not push this branch to main as a test. Keep unrelated work and the separate Google Cloudflare account out of this project. If the public build has changed, rebase or merge the new work and regenerate and retest the old-client bridge. Never bypass its digest checks.
2. **Prepare the API independently.** Verify the current analytics connection is isolated, preserve the original database and check the existing secret and reminder settings. Retain the current scheduler. The new equipment screen uses a single-icon PATCH, so the compatible Render endpoint must be healthy before switching the public interface. Leave the queue URL unset and verify the existing UI still works. If deployment is tied to the main branch, isolate API and frontend rollout controls before making any change. Never introduce an extra paid instance.
3. **Stage public assets.** Use only the KA free Cloudflare account and a static Pages project. Upload only `artifacts/kingdom-adventures/dist/pages-assets` from the reviewed build. This directory has 4,822 entries including the manifest, header rules, 404 page and continuity archive. The largest is 3,984,167 bytes. Do not publish the source tree, local fixture data, private evidence or the original entry bundle. Retain the original host and previous releases.
4. **Verify the pin.** Record the exact immutable HTTPS deployment origin. From the matching same-origin build run `node scripts/release-assets.mjs verify --all` with `KA_ASSET_ORIGIN` set to the pin and `KA_KEEP_PREVIOUS_CLIENT=1`. Accept only the reviewed manifest, all 4,818 matches, correct header behavior and the verified 179-file archive. A branch alias, redirect, missing file or mismatch stops this phase.
5. **Preview first.** Use a linked Git preview build with `KA_ASSET_ORIGIN` set to that verified pin, `KA_ASSET_MODE=media` and `KA_KEEP_PREVIOUS_CLIENT=1`. Do not use the offline rendering flag or the PC's previous-build path on Vercel. Recheck the manifest produced on the actual build platform. The activation script rejects a mismatch. Keep deployment protection intact and use authorized preview access.
6. **Exercise the real preview.** Check the homepage, an older open tab, Jobs, World Map, a reward dialog, automatic scrolling, mobile Search, a real missing asset and fallback with the mirror blocked. Verify the five legacy rewrites and first-party worker, API cookies and canonical URLs. Check sign-in, an authorized test profile, guide access, reminders without sending real messages, event arrival and no duplicate counts. Confirm a working way to restore the previous production alias. Watch actual requests and error reports. No new uptime monitor was started by these tests.
7. **Promote only after approval and passing checks.** Keep the same domain and API paths. Confirm the public alias serves the verified build, repeat a low-volume smoke test and observe failures, blank screens, account saves, real transfer and billing counters. Keep the old deployment and archive. Any new sign-in, profile integrity, startup or routing failure stops the rollout.
8. **Consider analytics buffering separately.** Use the dedicated analytics database and the files under `infrastructure/analytics-buffer`. Verify free D1 and Worker limits, independent scheduling and CPU use at actual volumes before enabling live writes. Keep the analytics key on Render only. The Worker and Render share a separate queue token. The optional producer URL is the final switch. Check the oldest pending event, drain, confirmed counts, authenticated dashboard totals, delayed days and daily compute. The local 640-event test does not certify the hosted CPU budget. Keep the full code split and other optional services off pending separate evidence.

## Recovery

- For a broken frontend, restore the previous working Vercel deployment to the same public alias and check Home, a deep link, a saved local profile and sign-in. Keep the old Pages pin available to tabs. Restoring the alias is faster than a rebuild. A private deployment URL alone is insufficient proof of recovery access.
- If the mirror fails, use the built-in first-party copies while restoring the previous working alias. For a fresh primary-only build omit both `KA_ASSET_ORIGIN` and `KA_KEEP_PREVIOUS_CLIENT`. A primary-only rebuild without the continuity archive is a separate release and needs fresh old-tab checks.
- If a new API version fails, restore a frontend that is compatible with the earlier API first, then restore the recorded working Render release and verify account, reminder and upload behavior. Never undo current player data by copying a stale local file.
- If buffering fails, remove only `KA_ANALYTICS_QUEUE_URL` first. Retain the dedicated analytics database connection, receiving endpoint, token and encryption key until outstanding batches have drained and daily totals reconcile. Retain pending rows on unconfirmed delivery. Do not switch writes back to the account database. Do not delete the original tables, queue or historical data.

## Reproducing the rehearsal

Use a clean checkout with the lockfile, Node 24, pnpm 10, Python, PostgreSQL 18, Chrome and matching Playwright Firefox and WebKit binaries. The local edge harness used Wrangler 4.176.2 and Miniflare 5.20261217.1 in a separate tools directory. Point `KA_EDGE_TOOLS` at that installation. Set `KA_TEST_WORKSPACE` to the workspace that holds the replay fixtures and `KA_PREVIOUS_PUBLIC_DIR` to the absolute path of the verified previous build. The prior application was built from `5dbc3799` with the public production API base. The live entry, Jobs module and stylesheet matched the reconstruction byte for byte.

Run the following from `artifacts/kingdom-adventures` in a clean local shell without activation flags. Stop on any nonzero exit. These steps do not deploy.

```powershell
$env:KA_PRERENDER_OFFLINE = '1'
$env:SEO_RENDER_WORKERS = '3'
pnpm run typecheck
pnpm run build
$env:KA_KEEP_PREVIOUS_CLIENT = '1'
pnpm run assets:pack
node scripts/check-sprite-pngs.mjs
node scripts/check-pages-runtime.mjs
node scripts/check-release-commands.mjs
node scripts/check-request-optimization.mjs
node --import ./tools/battle-setup-check/register.mjs scripts/check-search-pages.mjs
node --import ./tools/battle-setup-check/register.mjs tools/job-skill-access-check.mjs
node scripts/architecture-checks.mjs
node scripts/check-first-switch.mjs
node scripts/check-stale-tabs.mjs
node scripts/check-cutover.mjs
node scripts/check-release-replay.mjs
$env:KA_CHECK_RELEASE = 'media'
node scripts/check-migration.mjs
$env:KA_CHECK_RELEASE = 'full'
node scripts/check-migration.mjs
node scripts/check-player-sessions.mjs
node scripts/check-free-capacity.mjs
$env:KA_BENCH_RELEASE = 'media'
node scripts/benchmark-map-interaction.mjs
node scripts/benchmark-migration.mjs / /equipment-stats /jobs /monsters /eggs /weekly-conquest /world-map-v2 /map-rewards /icon-library /world-builder
```

By default the cross-browser scripts cover Chrome and Firefox. Repeat the six browser commands starting with `check-first-switch` and ending with the second `check-migration` with `KA_TEST_ENGINES=webkit` and its matching browser directory. For isolated API verification, run `node tools/migration-check.mjs` from `artifacts/api-server` after packaging. The final API check opens the equipment page, so it requires the completed matching web build. It starts and closes its own temporary PostgreSQL cluster. Keep performance measurements separate from other test loads.

The [free infrastructure plan](zero-cost-infrastructure-plan.md) records the data separation intent. Recheck the provider limits for [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Vercel Analytics](https://vercel.com/docs/analytics/limits-and-pricing), [Pages](https://developers.cloudflare.com/pages/platform/limits/), [static requests](https://developers.cloudflare.com/pages/functions/pricing/), [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [Render](https://render.com/docs/free) and [Neon](https://neon.com/docs/introduction/plans) before any switch.
