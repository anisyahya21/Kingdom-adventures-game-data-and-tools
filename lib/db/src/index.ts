import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

// A suspended endpoint or network reset can disconnect an *idle* client.
// pg removes that client, but an unhandled Pool error also exits the API.
function handleIdleDisconnect(source: string) {
  return () => console.warn(`Database disconnected an idle ${source} client. The next request will reconnect.`);
}

export const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
pool.on("error", handleIdleDisconnect("account"));
export const db = drizzle(pool, { schema });

// A separate project is optional for local and legacy deployments. Never fall back
// to the accounts database on a runtime analytics failure when configured.
const analyticsUrl = process.env.ANALYTICS_DATABASE_URL?.trim();
export const analyticsPool = analyticsUrl
  ? new Pool({ connectionString: analyticsUrl, max: 4, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 })
  : pool;
if (analyticsPool !== pool) analyticsPool.on("error", handleIdleDisconnect("analytics"));
export const analyticsDb = analyticsUrl ? drizzle(analyticsPool, { schema }) : db;

export * from "./schema";
