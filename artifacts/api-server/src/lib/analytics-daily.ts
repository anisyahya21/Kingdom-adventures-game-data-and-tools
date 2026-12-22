import { analyticsPool as pool } from "@workspace/db";
import { HUMAN_TRAFFIC_SQL } from "./human-traffic";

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
  await pool.query(
    `INSERT INTO analytics_site_daily(date, views, unique_visitors, signed_in_users, sessions)
      SELECT (timestamp AT TIME ZONE $1)::date,
        count(*) FILTER (WHERE ${HUMAN_TRAFFIC_SQL}), count(DISTINCT anon_id) FILTER (WHERE ${HUMAN_TRAFFIC_SQL}),
        count(DISTINCT user_id) FILTER (WHERE ${HUMAN_TRAFFIC_SQL}), count(DISTINCT session_id) FILTER (WHERE ${HUMAN_TRAFFIC_SQL})
      FROM analytics_events
      ${delayed ? `CROSS JOIN (
        SELECT DISTINCT (t AT TIME ZONE $1)::date AS day
        FROM unnest($2::timestamptz[]) AS dates(t)
      ) affected` : ""}
      WHERE event_type='page_view' AND ${range}
      GROUP BY 1
      ON CONFLICT(date) DO UPDATE SET views=excluded.views, unique_visitors=excluded.unique_visitors,
        signed_in_users=excluded.signed_in_users, sessions=excluded.sessions, updated_at=now()`,
    [ANALYTICS_TIMEZONE, selection],
  );
}
