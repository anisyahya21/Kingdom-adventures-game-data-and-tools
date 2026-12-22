import {
  AUTOMATION_USER_AGENT_PATTERN,
  isAnalyticsOrigin,
  isAutomationUserAgent,
} from "../../../kingdom-adventures/src/lib/analytics-policy";
export { isAnalyticsOrigin, isAutomationUserAgent };

// Constant policy only; no request data is interpolated into SQL.
const humanAgent = `nullif(trim(analytics_events.user_agent),'') IS NOT NULL
  AND analytics_events.user_agent !~* '${AUTOMATION_USER_AGENT_PATTERN}'`;
const includedEvent = `NOT EXISTS (SELECT 1 FROM analytics_traffic_exclusions excluded WHERE excluded.event_id=analytics_events.event_id)`;
export const HUMAN_TRAFFIC_SQL = `${humanAgent} AND ${includedEvent}`;

// Expects a CTE named candidates containing page views. Run the expensive
// crawler check once per distinct agent. Keep reviewed exclusions per event.
// Retain non-human rows here so bot-only days still get a zero daily total.
export const CLASSIFY_VIEWS_SQL = `
  agents AS MATERIALIZED (SELECT DISTINCT user_agent FROM candidates),
  human_agents AS MATERIALIZED (SELECT user_agent FROM agents analytics_events WHERE ${humanAgent}),
  classified AS (
    SELECT analytics_events.*, (h.user_agent IS NOT NULL AND ${includedEvent}) AS human
    FROM candidates analytics_events LEFT JOIN human_agents h USING (user_agent)
  )`;
