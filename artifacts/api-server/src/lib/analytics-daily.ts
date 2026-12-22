import { analyticsPool as pool } from "@workspace/db";
import { CLASSIFY_VIEWS_SQL } from "./human-traffic";

export const ANALYTICS_TIMEZONE = "Europe/Berlin";

// A delivery can arrive after an extended outage. Recount just the Berlin
// calendar days spanned by its timestamps, even when the dashboard has
// already rolled past those dates. Never add counts during a replay.
export async function refreshSiteDays(selection: boolean | Date[]) {
  const delayed = Array.isArray(selection);
  const range = delayed
    ? `timestamp >= (affected.day::timestamp AT TIME ZONE $1)
        AND timestamp < ((affected.day + 1)::timestamp AT TIME ZONE $1)`
    : `($2::boolean OR timestamp >= COALESCE(
        ((SELECT max(date)-1 FROM analytics_site_daily)::timestamp AT TIME ZONE $1), '-infinity'::timestamptz))`;
  const initializeCoverage = delayed ? "" : `initialize_coverage AS (
    INSERT INTO analytics_history_coverage(start_date,end_date,source)
    SELECT (timestamp AT TIME ZONE $1)::date,NULL,'Current collection' FROM analytics_events
    WHERE event_type='page_view' AND NOT EXISTS (SELECT 1 FROM analytics_history_coverage)
    ORDER BY timestamp LIMIT 1 ON CONFLICT DO NOTHING
  ),`;
  await pool.query(
    `WITH ${initializeCoverage} candidates AS MATERIALIZED (
      SELECT event_id,user_agent,anon_id,user_id,session_id,(timestamp AT TIME ZONE $1)::date AS date
      FROM analytics_events
      ${delayed ? `CROSS JOIN (
        SELECT DISTINCT (t AT TIME ZONE $1)::date AS day
        FROM unnest($2::timestamptz[]) AS dates(t)
      ) affected` : ""}
      WHERE event_type='page_view' AND ${range}
    ), ${CLASSIFY_VIEWS_SQL}
      INSERT INTO analytics_site_daily(date, views, unique_visitors, signed_in_users, sessions)
      SELECT date, count(*) FILTER (WHERE human), count(DISTINCT anon_id) FILTER (WHERE human),
        count(DISTINCT user_id) FILTER (WHERE human), count(DISTINCT session_id) FILTER (WHERE human)
      FROM classified
      GROUP BY 1
      ON CONFLICT(date) DO UPDATE SET views=excluded.views, unique_visitors=excluded.unique_visitors,
        signed_in_users=excluded.signed_in_users, sessions=excluded.sessions, updated_at=now()`,
    [ANALYTICS_TIMEZONE, selection],
  );
}
