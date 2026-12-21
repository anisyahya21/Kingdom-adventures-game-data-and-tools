import app from "./app";
import { startJazaGuideRefresh } from "./lib/jaza-guide-cache";
import { logger } from "./lib/logger";
import { ensureProfileSchema } from "./lib/profile-schema";
import { ensureAdminRoleSchema, ensureAdminAnalyticsSchema, refreshDailyAnalytics } from "./lib/admin-analytics";
import { verifyDiscordOAuthReadiness } from "./lib/discord-oauth-readiness";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);
const host = "0.0.0.0";

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

await ensureProfileSchema();
await ensureAdminRoleSchema();
// Analytics is deliberately not on the critical API startup path. A configured
// dedicated database is initialized and backfilled by the deployment migration.
if (!process.env.ANALYTICS_DATABASE_URL?.trim()) {
  void ensureAdminAnalyticsSchema()
    .then(() => refreshDailyAnalytics(true))
    .catch((error) => logger.error({ error }, "Analytics initialization failed"));
}

app.listen({ port, host }, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port, host }, "Server listening");
  startJazaGuideRefresh();
  void verifyDiscordOAuthReadiness();
});
