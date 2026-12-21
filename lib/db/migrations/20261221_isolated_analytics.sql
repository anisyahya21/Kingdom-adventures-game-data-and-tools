-- Independent analytics database; never run against the account database.
CREATE TABLE IF NOT EXISTS analytics_events (
 event_id text PRIMARY KEY, timestamp timestamptz NOT NULL DEFAULT now(),
 event_type text NOT NULL, route text NOT NULL, tool_slug text,
 user_id uuid, anon_id text NOT NULL, session_id text NOT NULL, referrer text,
 user_agent text, country text
);
CREATE INDEX IF NOT EXISTS analytics_events_timestamp_idx ON analytics_events(timestamp);
CREATE INDEX IF NOT EXISTS analytics_events_event_type_idx ON analytics_events(event_type);
CREATE INDEX IF NOT EXISTS analytics_events_route_idx ON analytics_events(route);
CREATE INDEX IF NOT EXISTS analytics_events_tool_slug_idx ON analytics_events(tool_slug);
CREATE INDEX IF NOT EXISTS analytics_events_user_id_idx ON analytics_events(user_id);
CREATE INDEX IF NOT EXISTS analytics_events_anon_id_idx ON analytics_events(anon_id);
CREATE TABLE IF NOT EXISTS analytics_daily_rollup (
 date date NOT NULL, route text NOT NULL, tool_slug text NOT NULL DEFAULT '',
 views integer NOT NULL DEFAULT 0, unique_users integer NOT NULL DEFAULT 0,
 unique_anons integer NOT NULL DEFAULT 0, logins integer NOT NULL DEFAULT 0,
 fallback_logins integer NOT NULL DEFAULT 0, PRIMARY KEY (date,route,tool_slug)
);
-- Additive only. Existing login identities, sessions and raw events are preserved.
CREATE TABLE IF NOT EXISTS analytics_traffic_exclusions (
  event_id text PRIMARY KEY,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS analytics_site_daily (
  date date PRIMARY KEY,
  views bigint NOT NULL DEFAULT 0,
  unique_visitors bigint NOT NULL DEFAULT 0,
  signed_in_users bigint NOT NULL DEFAULT 0,
  sessions bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS analytics_history_coverage (
  start_date date PRIMARY KEY,
  end_date date,
  source text NOT NULL,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
