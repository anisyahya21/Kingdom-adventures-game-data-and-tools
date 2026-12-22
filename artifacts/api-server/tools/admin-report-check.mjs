// Compare the real pre-migration report with the current one on invented data.
// Requires a checkout with the baseline commit and local PostgreSQL binaries.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { temporaryDatabase } from "./disposable-pg.mjs";

const root = path.resolve(import.meta.dirname, "..");
const baseline = "52c597b83343880072cf2bb1980bd3543cbb2703";
const source = execFileSync("git", ["show", baseline + ":artifacts/api-server/src/lib/admin-analytics.ts"], { cwd: root, encoding: "utf8" });
const pg = await temporaryDatabase();
const pools = [];
const results = [];
async function load(before) {
  const outfile = path.join(pg.dir, pools.length + (before ? "before.mjs" : "after.mjs"));
  await build({
    stdin: { contents: 'export {pool,analyticsPool} from "@workspace/db";export * from "./src/lib/admin-analytics";', resolveDir: root },
    plugins: before ? [{ name: "original-report", setup(builder) {
      builder.onLoad({filter: /[\\/]admin-analytics\.ts$/}, () => ({contents:source, loader:"ts", resolveDir:path.join(root, "src/lib")}));
    }}] : [],
    bundle: true, platform:"node", format:"esm", outfile,
    loader:{ ".sql":"text", ".txt":"text" }, external:["pg-native","pino","pino-http"],
    banner:{ js:'import {createRequire} from "node:module";const require=createRequire(import.meta.url);' }, logLevel:"warning",
  });
  const mod = await import(pathToFileURL(outfile).href);
  pools.push(mod.analyticsPool, mod.pool);
  const query = mod.analyticsPool.query.bind(mod.analyticsPool);
  let queries, active = 0, peak;
  mod.analyticsPool.query = async (...args) => {
    queries++;
    peak = Math.max(peak, ++active);
    try { return await query(...args); } finally { active--; }
  };
  return async (params) => {
    queries = peak = 0;
    const start = performance.now();
    const data = await mod.readAnalytics(params);
    const ms = Math.round(performance.now()-start);
    const {latestEvent, batchMinutes, ...shared} = data;
    if (!before) {
      assert.equal(batchMinutes, null);
      assert.equal(latestEvent?.toISOString() ?? null, newest);
    }
    return {shared, stats:{queries, peak, ms}};
  };
}
const RealDate = Date;
let newest = null;
try {
  const client = await pg.client();
  await client.query("CREATE DATABASE report_test");
  process.env.DATABASE_URL = pg.connection("postgres");
  process.env.ANALYTICS_DATABASE_URL = pg.connection("report_test");
  delete process.env.KA_ANALYTICS_QUEUE_URL;
  const db = await pg.client("report_test");
  await db.query(await readFile(path.join(root,"../../lib/db/migrations/20261221_isolated_analytics.sql"),"utf8"));
  const now = (await db.query("SELECT now() AS t")).rows[0].t.getTime();
  // Make both rolling windows cover exactly the same instants.
  globalThis.Date = class extends RealDate { constructor(...args) { if (args.length) super(...args); else super(now); } };
  let old = await load(true), current = await load(false);
  async function check(name, params, reverse=false) {
    const a = reverse ? await current(params) : await old(params);
    const b = reverse ? await old(params) : await current(params);
    assert.deepEqual(b.shared, a.shared, name);
    const result = {name, before: reverse ? b.stats : a.stats, after: reverse ? a.stats : b.stats, views:a.shared.totals.views, days:a.shared.daily.length};
    results.push(result);
    console.log(JSON.stringify(result));
    return a.shared;
  }
  await check("empty", {days:"30"});
  await db.query(`INSERT INTO analytics_events (event_id,timestamp,event_type,route,tool_slug,user_id,anon_id,session_id,user_agent)
    SELECT 'e'||n, $1::timestamptz - (n-1) * interval '118 seconds',
      CASE WHEN n%71=0 THEN 'login' ELSE 'page_view' END, '/page-'||(n%67),
      CASE WHEN n%11=0 THEN NULL WHEN n%13=0 THEN '' ELSE 'tool-'||(n%52) END,
      CASE WHEN n%7=0 THEN md5('account'||(n%290))::uuid END, 'a'||(n%3051), 's'||(n%5287),
      CASE WHEN n%67=0 THEN NULL WHEN n%43=0 THEN '  ' WHEN n%37=0 THEN 'Mozilla/5.0 Googlebot/2.1'
      WHEN n%131=0 THEN 'CUBOT' ELSE 'Mozilla/5.0 (Linux; Android 12; Device '||(n%1337)||') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36' END
      FROM generate_series(1,81342) n`, [new Date(now-1)]);
  await db.query(`INSERT INTO analytics_traffic_exclusions(event_id,reason)
    SELECT 'e'||n,'fixture' FROM generate_series(49,81342,49) n;
    ANALYZE analytics_events; ANALYZE analytics_traffic_exclusions`);
  newest = (await db.query("SELECT max(timestamp) AS t FROM analytics_events WHERE event_type='page_view'")).rows[0].t.toISOString();
  // A fresh module simulates first use after startup, with daily counts already populated.
  const seed = await load(true);
  await seed({ days:"30" });
  old = await load(true);
  current = await load(false);
  const coldOld = await old({days:"30"});
  const coldNew = await current({days:"30"});
  assert.deepEqual(coldOld.shared, coldNew.shared);
  const first = {name:"initial-30d",before:coldOld.stats,after:coldNew.stats,views:coldNew.shared.totals.views};
  results.push(first);
  console.log(JSON.stringify(first));
  await db.query(`DELETE FROM analytics_history_coverage;
    INSERT INTO analytics_history_coverage(start_date,end_date,source)
    SELECT min(date),min(date)+7,'import' FROM analytics_site_daily
    UNION ALL SELECT min(date)+12,NULL,'current' FROM analytics_site_daily`);
  for (let i=0;i<3;i++) await check("30d-"+(i+1),{days:"30"},i%2===0);
  await check("7d",{days:"7"});
  await check("24h",{hours:"24"},true);
  await check("today",{days:"1"});
  await check("90d",{days:"90"},true);
  const all = await check("all",{days:"all"});
  assert.equal(all.unavailableDays,4);
  await check("custom",{from:all.daily[5].date,to:all.daily[16].date},true);
  await check("first-day",{from:all.firstDate,to:all.firstDate});
  await assert.rejects(current({from:"1971-02-01"}), /Stored history begins/);
  const output = { baseline, syntheticRows:81342, syntheticOnly:true, exactMatches:results.length, results };
  await writeFile(path.join(root, ".tmp/admin-report-check.json"),JSON.stringify(output,null,2)+"\n");
} finally {
  globalThis.Date = RealDate;
  try { await Promise.all([...new Set(pools)].map(p=>p.end())); }
  finally { await pg.close(); }
}
