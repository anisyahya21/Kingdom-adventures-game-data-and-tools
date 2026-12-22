import { analyticsPool as pool, pool as corePool } from "@workspace/db";
import migration from "../../../../lib/db/migrations/20261027_account_admin_analytics.sql";
import isolatedMigration from "../../../../lib/db/migrations/20261221_isolated_analytics.sql";
import { CLASSIFY_VIEWS_SQL } from "./human-traffic";
import { batchingActive } from "./analytics-queue";
import { ANALYTICS_TIMEZONE, refreshSiteDays } from "./analytics-daily";

export { ANALYTICS_TIMEZONE };

export async function ensureAdminRoleSchema() {
  await corePool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false");
}

export async function ensureAdminAnalyticsSchema() {
  await ensureAdminRoleSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query("SELECT pg_advisory_xact_lock(20261027, 1)");
    await client.query(process.env.ANALYTICS_DATABASE_URL?.trim() ? isolatedMigration : migration);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

let refreshedAt = 0;
// Dedicated storage is backfilled and verified before enabling its URL.
let needsFullRefresh = !process.env.ANALYTICS_DATABASE_URL?.trim();
let refreshing: Promise<void> | undefined;
export function refreshDailyAnalytics(force = false): Promise<void> {
  if (refreshing) return refreshing;
  if (!force && Date.now() - refreshedAt < 60000) return Promise.resolve();
  refreshing = (async () => {
    // First run backfills all history. Later runs recalculate only the latest two
    // dates and new dates, making interrupted/back-to-back runs repeatable.
    await refreshSiteDays(force || needsFullRefresh);
    needsFullRefresh = false;
    refreshedAt = Date.now();
  })().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

function dateString(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const time = Date.parse(value);
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}

export function analyticsRange(
  query: Record<string, unknown>,
  firstDate: string,
  today: string,
) {
  const end = typeof query.to === "string" ? query.to : today;
  const days = query.days === "all" ? null : Number(query.days ?? 30);
  if (
    days !== null &&
    (!Number.isSafeInteger(days) || days < 1 || days > 365250)
  )
    throw new Error("Choose valid dates or a valid reporting period.");
  const time = Date.parse(end);
  const suggested =
    days === null || !Number.isFinite(time)
      ? firstDate
      : new Date(time - (days - 1) * 86400000).toISOString().slice(0, 10);
  const start =
    typeof query.from === "string"
      ? query.from
      : suggested < firstDate
        ? firstDate
        : suggested;
  if (!dateString(start) || !dateString(end) || start > end || end > today)
    throw new Error(
      "Choose valid dates, with the end date no later than today.",
    );
  if (start < firstDate) throw new Error(`Stored history begins ${firstDate}.`);
  return { start, end };
}

export async function readAnalytics(query: Record<string, unknown>) {
  if (query.hours !== undefined && query.hours !== "24")
    throw new Error("Choose valid dates or the 24-hour duration.");
  const rolling = query.hours === "24";
  const toInstant = rolling ? new Date().toISOString() : null;
  const fromInstant = rolling
    ? new Date(Date.parse(toInstant!) - 86400000).toISOString()
    : null;
  await refreshDailyAnalytics();
  const metadata = (
    await pool.query(
      `SELECT
    (SELECT coalesce(json_agg(c ORDER BY c."from"), '[]') FROM (
      SELECT to_char(start_date,'YYYY-MM-DD') AS "from",
        to_char(coalesce(end_date,(now() AT TIME ZONE $1)::date),'YYYY-MM-DD') AS "to",source
      FROM analytics_history_coverage
    ) c) AS coverage,
    (SELECT max(timestamp) FROM analytics_events WHERE event_type='page_view') AS latest,
    to_char(min(date),'YYYY-MM-DD') AS first_date,
    to_char((now() AT TIME ZONE $1)::date,'YYYY-MM-DD') AS today
    FROM analytics_site_daily`,
      [ANALYTICS_TIMEZONE],
    )
  ).rows[0];
  const firstDate: string = metadata.first_date || metadata.today;
  const rollingStartDate = rolling
    ? new Intl.DateTimeFormat("en-CA", { timeZone: ANALYTICS_TIMEZONE }).format(
        new Date(fromInstant!),
      )
    : "";
  const { start, end } = analyticsRange(
    rolling
      ? {
          from: rollingStartDate < firstDate ? firstDate : rollingStartDate,
          to: metadata.today,
        }
      : query,
    firstDate,
    metadata.today,
  );
  const bounds = [start, end, ANALYTICS_TIMEZONE, fromInstant, toInstant];
  // One snapshot for the current period, comparison, and both rankings.
  // Never sum daily unique counts, as the same browser can return later.
  const dayCounts = rolling
    ? `SELECT (timestamp AT TIME ZONE $3)::date AS date, count(*) AS views,
         count(DISTINCT anon_id) AS unique_visitors, count(DISTINCT user_id) AS signed_in_users
       FROM eligible WHERE current_period GROUP BY 1`
    : `SELECT date,views,unique_visitors,signed_in_users FROM analytics_site_daily
       WHERE date BETWEEN $1::date AND $2::date`;
  const report = (await pool.query(
    `WITH periods AS (
       SELECT coalesce($4::timestamptz-interval '24 hours',
                ($1::date-($2::date-$1::date+1))::timestamp AT TIME ZONE $3) AS previous_start,
              coalesce($4::timestamptz,$1::date::timestamp AT TIME ZONE $3) AS current_start,
              coalesce($5::timestamptz,($2::date+1)::timestamp AT TIME ZONE $3) AS current_end
     ), candidates AS MATERIALIZED (
       SELECT event_id,user_agent,anon_id,user_id,session_id,route,tool_slug,timestamp,
              timestamp >= current_start AS current_period
       FROM analytics_events CROSS JOIN periods
       WHERE event_type='page_view' AND timestamp >= previous_start AND timestamp < current_end
     ), ${CLASSIFY_VIEWS_SQL}, eligible AS MATERIALIZED (
       SELECT anon_id,user_id,session_id,route,tool_slug,timestamp,current_period
       FROM classified WHERE human
     ), day_counts AS (${dayCounts}),
     days AS (
       SELECT to_char(d.date,'YYYY-MM-DD') AS date, coalesce(s.views,0)::int AS views,
              coalesce(s.unique_visitors,0)::int AS "uniqueVisitors", coalesce(s.signed_in_users,0)::int AS "signedInUsers"
       FROM generate_series($1::date::timestamp,$2::date::timestamp,'1 day') d(date)
       LEFT JOIN day_counts s ON s.date=d.date::date
     ), totals AS (
       SELECT count(*)::int AS views, count(DISTINCT anon_id)::int AS "uniqueVisitors",
              count(DISTINCT session_id)::int AS sessions, count(DISTINCT user_id)::int AS "signedInUsers"
       FROM eligible WHERE current_period
     ), prior AS (
       SELECT count(*)::int AS views, count(DISTINCT anon_id)::int AS "uniqueVisitors"
       FROM eligible WHERE NOT current_period
     ), pages AS (
       SELECT route,count(*)::int AS views FROM eligible WHERE current_period
       GROUP BY route ORDER BY views DESC,route LIMIT 50
     ), tools AS (
       SELECT tool_slug AS "toolSlug",count(*)::int AS views FROM eligible
       WHERE current_period AND coalesce(tool_slug,'')<>'' GROUP BY tool_slug ORDER BY views DESC,tool_slug LIMIT 50
     )
     SELECT (SELECT json_agg(days ORDER BY date) FROM days) AS daily,
            (SELECT row_to_json(totals) FROM totals) AS totals,
            (SELECT coalesce(json_agg(pages ORDER BY views DESC,route),'[]') FROM pages) AS pages,
            (SELECT coalesce(json_agg(tools ORDER BY views DESC,"toolSlug"),'[]') FROM tools) AS tools,
            prior.views, prior."uniqueVisitors",
            to_char(previous_start AT TIME ZONE $3,'YYYY-MM-DD') AS "from",
            to_char(coalesce(($4::timestamptz AT TIME ZONE $3)::date,$1::date-1),'YYYY-MM-DD') AS "to"
     FROM prior CROSS JOIN periods`,
    bounds,
  )).rows[0];
  const { daily, totals, pages, tools, ...previous } = report;
  const coverage: { from: string; to: string; source: string }[] = metadata.coverage;
  const known = (date: string) =>
    coverage.some((c) => date >= c.from && date <= c.to);
  type Day = {date: string; views: number; uniqueVisitors: number; signedInUsers: number};
  const dailyRows = (daily as Day[]).map((row) =>
    known(row.date)
      ? row
      : { ...row, views: null, uniqueVisitors: null, signedInUsers: null },
  );
  return {
    from: start,
    to: end,
    latestEvent: metadata.latest,
    batchMinutes: batchingActive() ? 30 : null,
    fromInstant,
    toInstant,
    firstDate,
    today: metadata.today,
    timezone: ANALYTICS_TIMEZONE,
    daily: dailyRows,
    coverage,
    unavailableDays: dailyRows.filter((row) => row.views === null).length,
    totals,
    pages,
    tools,
    previous: {
      ...previous,
      complete: coverage.some(
        (c) => previous.from >= c.from && previous.to <= c.to,
      ),
    },
    definitions: {
      uniqueVisitors:
        "Estimated human browser visitors, excluding known automation and explicitly reviewed suspect traffic. Not proof of individual people.",
      views: "Tracked page views, including repeat visits.",
      dailyRetention:
        "Daily totals have no expiry. Existing raw events are preserved.",
    },
  };
}
