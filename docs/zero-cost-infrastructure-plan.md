# Zero-cost infrastructure plan — 2026-12-21

## Phase 1: analytics isolation
- Keep the existing production Neon database for users, sessions, profiles, shared state and reminders. Do not remove any original analytics tables.
- Provision a separate free Neon project in the same region for analytics. Initialize it using `lib/db/migrations/20261221_isolated_analytics.sql`. The user ID is a nullable attribution value, not a foreign key into the accounts project.
- Copy raw analytics events by event ID, retaining original timestamps, anonymous/session IDs, user attribution, exclusions, site daily totals and coverage metadata. Verify counts and deterministic row fingerprints before activation. Preserve the source for rollback.
- Set Render's optional `ANALYTICS_DATABASE_URL` secret only after the data is verified. With it configured, every analytics insert and dashboard query uses the dedicated pool; errors must not fall back into the accounts database.
- Keep account/session authorization in the existing core DB. Avoid mandatory analytics initialization or historical backfill during API startup. Dedicated analytics daily refresh updates recent dates; after imports or historical corrections explicitly rebuild the historical rollups.
- At cutover, reconcile events written to the previous DB while the old deployment was live. Check five-day report windows, exact distinct visitor/session totals, exclusions and Berlin date boundaries; check authenticated admin access and guest browsing. Rollback must reconcile new-only events first, rather than silently reverting to stale history.

## Phase 2: analytics ingestion efficiency
- Test Vercel Queues on Hobby or Cloudflare Workers + D1 availability. Queue writes durably and align their processing to fixed half-hour windows, not a fixed delay per event. Preserve server timestamps, deduplicate event IDs, report dashboard freshness, and test retry behavior.
- Keep anonymous requests off the production DB. Do not make analytics delivery a dependency of page loading.
- Cloudflare D1 removes time-based compute billing but needs a verified SQLite port of exact historical reporting and account access. Do not activate a paid plan. Compare real traffic volumes and database limits before moving the dashboard again.

## Phase 3: reduce Render dependence
- Establish reliable reminder delivery using an independently scheduled job before removing the background traffic that currently wakes Render. Guard repeated delivery with idempotent due keys and validate cron authentication.
- Consider a same-origin guest session response at Vercel for requests without the session cookie. Retain the existing signed-in auth flow and no-store behavior. Test profile sync, Discord/Telegram login, reminders and guide updates.
- Move lightweight endpoints only after measuring invocation limits and cold starts; leave heavy optimizer work on suitable compute. Avoid creating duplicate accounts simply to evade shared provider quotas.
- Monitor Neon compute separately by project and Vercel/Render usage. Free quotas are finite; if analytics exhausts its quota it must fail independently, not compromise the core site.

No provider migration should delete production data, require a paid subscription, or remove existing user-visible behavior without an explicit decision.
