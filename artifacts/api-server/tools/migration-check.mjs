import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { temporaryDatabase } from "./disposable-pg.mjs";
import { isolate, launchOptions, makeFixture, ready } from "../../kingdom-adventures/scripts/migration-local.mjs";

const api = path.resolve(import.meta.dirname, "..");
const web = path.resolve(api, "../kingdom-adventures");
const worker = path.resolve(api, "../../infrastructure/analytics-buffer");
const { chromium } = createRequire(path.join(web, "package.json"))("playwright-core");
const { Miniflare, convertV4MiniflareOptions } = createRequire(path.resolve(
  process.env.KA_EDGE_TOOLS || path.join(web, ".tmp/migration/edge-tools"), "package.json"))("miniflare");
const report = { status: "running", checks: [], synthetic: true, externalRequests: 0 };
const file = path.join(api, "dist/migration-api-check.json");
const started = Date.now();
async function save(check) {
  if (check) report.checks.push(check);
  report.elapsedSeconds = (Date.now() - started) / 1000;
  await writeFile(file, JSON.stringify(report, null, 2));
  if (check) console.log(report.checks.length, check);
}
const token = randomBytes(32).toString("hex");
const key = randomBytes(32).toString("hex");
const owner = randomUUID(), session = randomUUID(), secondUser = randomUUID();
const originalFetch = globalThis.fetch;
const originalCwd = process.cwd();
const realDate = Date;
let server, mod, mf, browser, fixture, base, db, analytics;
const pg = await temporaryDatabase();
const events = [];
const posted = [];
const deliveries = [];
let loseAck = false;
let allowQueue = true;
const status = async (client, sql) => (await client.query(sql)).rows[0];
const countEvents = async client => (await status(client, "select count(*)::int as n from analytics_events")).n;
const apiHeaders = { "content-type": "application/json", "user-agent": "Mozilla/5.0 Local Fixture", origin: "https://kingdom-adventures-community-tools.vercel.app" };
async function call(route, { method, cookie, body, headers = {} } = {}) {
  const response = await originalFetch(base + "/ka-api" + route, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { ...apiHeaders, ...(cookie ? { cookie: "ka_session=" + cookie } : {}), ...headers },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  const result = await response.text();
  let json;
  try { json = JSON.parse(result); } catch { json = {}; }
  return { code: response.status, cache: response.headers.get("cache-control"), changesCookie: response.headers.has("set-cookie"), json };
}
function view(id, route = "/jobs") {
  return { eventId: id, eventType: "page_view", route, anonId: "test-visitor", sessionId: "test-session" };
}
const send = (body, cookie, headers) => call("/ka/analytics/events", { body, cookie, headers });
try {
  await mkdir(path.dirname(file), { recursive: true });
  await save();
  process.chdir(pg.dir);
  await mkdir("data");
  await mkdir("dist");
  await copyFile(path.join(api, "data/ka_shared.json"), "data/ka_shared.json");
  for (const name of Object.keys(process.env)) {
    if (/^(DATABASE_|ANALYTICS_|KA_ANALYTICS_|DISCORD_|TELEGRAM_|AUTH_|WEB_PUSH_|VAPID_|EVENT_REMINDER_|ADMIN_BROWSER_CHECK)/.test(name)) delete process.env[name];
  }
  Object.assign(process.env, { NODE_ENV: "test", LOG_LEVEL: "silent", TZ: "UTC", AUTH_COOKIE_SECURE: "false" });
  if (!process.argv.includes("--skip-legacy")) {
    await pg.legacyConfig();
    execFileSync(process.execPath, [path.join(api, "tools/account-admin-analytics-check.mjs")], {
      env: { ...process.env, LOCALAPPDATA: pg.dir, KA_LOCAL_CHECK_REPORT: pg.dir },
      stdio: ["ignore", "ignore", "inherit"], windowsHide: true, timeout: 60000,
    });
    const legacy = JSON.parse(await readFile("server-report.json"));
    assert.equal(legacy.result, "PASS");
    report.legacy = legacy.checks;
    await save("Original account, reminder, admin and Discord OAuth regression suite");
  }
  db = await pg.client();
  await db.query("CREATE DATABASE tracking");
  analytics = await pg.client("tracking");
  // Use the same disposable core fixture as the original integration check.
  await db.query(await readFile(path.join(api, "tools/account-test-schema.sql"), "utf8"));
  const reminderKey = "ka_event_reminder_subscriptions_v1";
  const savedAccountLinks = { subscriptions: [], discordConnections: [{ clientId:"saved-connection", username:"Test" }] };
  await db.query("INSERT INTO app_state(key,value) VALUES($1,$2::jsonb)",[reminderKey,JSON.stringify(savedAccountLinks)]);
  await writeFile("data/event-reminder-subscriptions.json", JSON.stringify({
    subscriptions: [{clientId:"deleted",subscriptionId:"stale-disk-copy"}], discordConnections:[],
  }));
  await db.query("INSERT INTO users(id,display_name) VALUES($1,'Test owner'),($2,'Other')", [owner, secondUser]);
  await db.query("INSERT INTO user_sessions(user_id,session_token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')", [owner, createHash("sha256").update(session).digest("hex")]);
  Object.assign(process.env, {
    DATABASE_URL: pg.connection("postgres"), ANALYTICS_DATABASE_URL: pg.connection("tracking"),
    KA_ANALYTICS_QUEUE_TOKEN: token, KA_ANALYTICS_QUEUE_KEY: key, TELEGRAM_BOT_TOKEN: "local-message-fixture",
  });
  // A hard offline boundary on every outbound request made by the real router.
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin === "https://api.telegram.org") {
      deliveries.push("telegram");
      await delay(20);
      return Response.json({ ok: true });
    }
    if (url.hostname === "127.0.0.1") {
      if (!allowQueue && url.pathname === "/events") return new Response(null, { status: 503 });
      return originalFetch(input, init);
    }
    throw Error("Outside network blocked during API fixture");
  };
  await build({
    stdin: { contents: 'export {default} from "./src/app"; export {pool,analyticsPool} from "@workspace/db";export * from "./src/lib/admin-analytics";export {collectEvent} from "./src/lib/analytics-queue";', resolveDir: api },
    bundle: true, platform: "node", format: "esm", outfile: path.resolve("dist/fixture.mjs"),
    loader: { ".sql": "text", ".txt": "text" }, external: ["pg-native", "pino", "pino-http"],
    banner: { js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);' }, logLevel: "warning",
  });
  mod = await import(pathToFileURL(path.resolve("dist/fixture.mjs")).href);
  await mod.ensureAdminAnalyticsSchema();
  await mod.ensureAdminAnalyticsSchema();
  await db.query("UPDATE users SET is_admin=true WHERE id=$1", [owner]);
  server = mod.default.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
  const reminderStore = async () => (await db.query("SELECT value FROM app_state WHERE key=$1",[reminderKey])).rows[0].value;
  assert.equal((await call("/ka/event-reminders/telegram/status")).code, 200);
  assert.deepEqual(await reminderStore(),savedAccountLinks);
  await save("Cold start preserves Discord connections and never restores deleted subscriptions from a stale file");
  const guest = await call("/auth/session");
  assert.deepEqual(guest.json, { authenticated: false, guest: true });
  assert.match(guest.cache, /no-store/);
  assert.equal((await call("/auth/session", { cookie: session })).json.user.id, owner);
  assert.equal((await call("/ka/admin/analytics")).code, 403);
  const profile = { version: 1, equipment: { Sword: 27 }, characters: [], valuables: {} };
  const saveProfile = { cookie: session, method: "PUT", body: { expectedAccountId: owner, revision: null, profile } };
  const saved = await call("/ka/account-player-profile", saveProfile);
  assert.equal(saved.code, 200);
  assert.deepEqual((await call("/ka/account-player-profile", { cookie: session })).json.profile, profile);
  assert.equal((await call("/ka/account-player-profile", saveProfile)).code, 409);
  assert.equal((await call("/ka/account-player-profile", { ...saveProfile, body: { ...saveProfile.body, expectedAccountId: secondUser } })).code, 403);
  await save("Two databases, repeatable schema, guest, admin, profile save, stale and wrong-account writes");
  assert.equal((await send(view("first"))).code, 200);
  assert.equal(await countEvents(analytics), 1);
  assert.equal(await countEvents(db), 0);
  await save("Direct mode writes only to the isolated database");
  const script = await readFile(path.join(worker, "worker.mjs"), "utf8");
  const config = JSON.parse(await readFile(path.join(worker, "wrangler.example.jsonc")));
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script, host: "127.0.0.1", compatibilityDate: config.compatibility_date,
    bindings: { KA_API_ORIGIN: "https://local-fixture.onrender.com", KA_ANALYTICS_QUEUE_TOKEN: token },
    d1Databases: ["BUFFER"],
    outboundService: async request => {
      assert.equal(request.url, "https://local-fixture.onrender.com/ka-api/ka/analytics/batch");
      const data = await request.json();
      posted.push(data);
      const response = await call("/ka/analytics/batch", { body: data, headers: { authorization: request.headers.get("authorization") } });
      if (loseAck) {
        console.log("Simulated lost acknowledgement after HTTP", response.code);
        return new Response("Unconfirmed", { status: 503 });
      }
      return Response.json(response.json, { status: response.code });
    },
  }));
  const d1 = await mf.getD1Database("BUFFER");
  await d1.prepare((await readFile(path.join(worker, "schema.sql"), "utf8")).trim()).run();
  const workerUrl = (await mf.ready).origin;
  assert.equal(new URL(workerUrl).hostname, "127.0.0.1");
  process.env.KA_ANALYTICS_QUEUE_URL = workerUrl;
  const clock = await mf.getWorker();
  const flush = async () => clock.scheduled({ cron: config.triggers.crons[0] });
  const pending = async () => (await d1.prepare("SELECT count(*) AS n FROM pending").first()).n;
  assert.equal((await originalFetch(workerUrl + "/events", { method: "POST", body: "test" })).status, 401);
  assert.equal((await call("/ka/analytics/batch", { body: { batch: [] } })).code, 401);
  assert.equal((await send(view("rejected"), null, { "user-agent": "Googlebot/2.1" })).json.skipped, true);
  assert.equal((await send(view("wrong-origin"), null, { origin: "https://example.invalid" })).json.skipped, true);
  assert.equal((await send(view("bad", "/bad\u0000input"))).code, 400);
  for (const field of ["route", "anonId", "eventId", "eventType", "sessionId", "toolSlug"]) {
    assert.equal((await send({ ...view("oversized"), [field]: "界".repeat(900) })).code, 400, field);
  }
  assert.equal(await pending(), 0);
  await save("Worker and batch authorization, invalid input and excluded traffic");
  const before = Date.now();
  const signed = { ...view("signed"), userId: secondUser };
  for (const [body, cookie] of [[signed, session], [view("guest"), undefined], [view("guest"), undefined]]) {
    assert.equal((await send(body, cookie)).code, 200);
  }
  assert.equal(await pending(), 3);
  assert.equal(await countEvents(analytics), 1);
  const record = await d1.prepare("SELECT * FROM pending LIMIT 1").first();
  assert.ok(!JSON.stringify(record).includes("test-visitor") && !JSON.stringify(record).includes(owner));
  const until = Date.now();
  loseAck = true;
  const interrupted = await flush().catch(error => ({ outcome: "failed", message: error.message }));
  console.log("First drain", interrupted, "local calls", posted.length);
  assert.equal(await pending(), 3);
  assert.equal(await countEvents(analytics), 3);
  loseAck = false;
  await flush();
  assert.equal(await pending(), 0);
  assert.equal(await countEvents(analytics), 3);
  const attribution = await status(analytics, "SELECT user_id, timestamp FROM analytics_events WHERE event_id='signed'");
  assert.equal(attribution.user_id, owner);
  assert.ok(attribution.timestamp.getTime() >= before && attribution.timestamp.getTime() <= until);
  assert.equal((await status(analytics, "SELECT user_id FROM analytics_events WHERE event_id='guest'")).user_id, null);
  const bad = { batch: [posted[0].batch[0], "invalid-record"] };
  assert.equal((await call("/ka/analytics/batch", { body: bad, headers: { authorization: "Bearer " + token } })).code, 400);
  await save("Encrypted queue, original timestamp, signed and anonymous attribution, duplicate and lost-ack replay");
  allowQueue = false;
  await send(view("fallback"));
  assert.equal(await countEvents(analytics), 4);
  allowQueue = true;
  await analytics.query("ALTER TABLE analytics_events RENAME TO offline_fixture");
  const accountSummary = await call("/ka/admin/overview?accountsOnly=1", {cookie: session});
  assert.equal(accountSummary.code, 200);
  assert.ok(accountSummary.json.users > 0 && accountSummary.json.activeSessions > 0);
  assert.equal("uniqueVisitors30d" in accountSummary.json, false);
  await send(view("outage"));
  const outage = await flush().catch(() => ({ outcome: "failed" }));
  assert.notEqual(outage.outcome, "ok");
  assert.equal(await pending(), 1);
  assert.equal((await call("/auth/session", { cookie: session })).json.user.id, owner);
  assert.deepEqual((await call("/ka/account-player-profile", { cookie: session })).json.profile, profile);
  assert.equal(await countEvents(db), 0);
  await analytics.query("ALTER TABLE offline_fixture RENAME TO analytics_events");
  await flush();
  assert.equal(await pending(), 0);
  assert.equal(await countEvents(analytics), 5);
  await save("Queue failure, database outage, independent account access and automatic recovery");
  const count = 640;
  for (let offset = 0; offset < count; offset += 16) {
    await Promise.all(Array.from({ length: 16 }, async (_, j) => {
      const result = await send(view("burst-" + (offset + j)));
      assert.equal(result.code, 200);
    }));
  }
  assert.equal(await pending(), count);
  const flushStart = Date.now();
  await flush();
  report.batch = { events: count, elapsedMs: Date.now() - flushStart, pending: await pending() };
  assert.equal(report.batch.pending, 0);
  assert.equal(await countEvents(analytics), 5 + count);
  // A five-day dashboard intentionally clips to the first recorded date.
  // Exercise an actual five-day range with one view on the earliest day.
  await analytics.query(`INSERT INTO analytics_events(event_id,timestamp,event_type,route,anon_id,session_id,user_agent)
    VALUES('four-days-ago',(((now() AT TIME ZONE 'Europe/Berlin')::date - 4) + time '12:00') AT TIME ZONE 'Europe/Berlin',
    'page_view', '/jobs', 'test-visitor', 'test-session', 'Mozilla/5.0 Local Fixture')`);
  await mod.refreshDailyAnalytics(true);
  const dashboard = await call("/ka/admin/analytics?days=5", { cookie: session });
  assert.equal(dashboard.code, 200);
  assert.equal(dashboard.json.batchMinutes, 30);
  assert.equal(dashboard.json.totals.views, count + 6);
  assert.equal(dashboard.json.totals.uniqueVisitors, 1);
  assert.equal(dashboard.json.totals.sessions, 1);
  assert.equal(dashboard.json.totals.signedInUsers, 1);
  assert.equal(dashboard.json.daily.length, 5);
  assert.equal(dashboard.json.daily.reduce((sum, d) => sum + d.views, 0), count + 6);
  assert.equal((await call("/ka/admin/analytics?hours=24", {cookie: session})).json.totals.views, count + 5);
  await save("640-event local burst, full drain, exact five-day totals, rolling 24-hour report and unique counts");
  const older = (await status(analytics, "SELECT timestamp FROM analytics_events WHERE event_id='four-days-ago'")).timestamp;
  const delayedView = { ...view("four-days-late"), timestamp: older, userAgent: apiHeaders["user-agent"] };
  await mod.collectEvent(delayedView);
  await mod.collectEvent({ ...delayedView, eventId: "four-days-late-2", anonId: "another-visitor" });
  assert.equal(await pending(), 2);
  loseAck = true;
  await flush().catch(() => {});
  loseAck = false;
  assert.equal(await pending(), 2);
  await flush();
  assert.equal(await pending(), 0);
  const repaired = (await call("/ka/admin/analytics?days=5", { cookie: session })).json;
  assert.equal(repaired.daily[0].views, 3);
  assert.equal(repaired.daily[0].uniqueVisitors, 2);
  assert.equal(repaired.totals.views, count + 8);
  assert.equal((await call("/ka/admin/analytics?hours=24", {cookie: session})).json.totals.views, count + 5);
  await save("Four-day outage repairs old daily counts exactly once without changing the last 24 hours");
  await send(view("drain-before-rollback"));
  delete process.env.KA_ANALYTICS_QUEUE_URL;
  await send(view("new-direct"));
  await flush();
  assert.equal(await pending(), 0);
  assert.equal(await countEvents(analytics), count + 10);
  assert.equal(await countEvents(db), 0);
  await save("Rollback to direct collection with an outstanding batch");
  // Only in the isolated pg_ctl cluster held by temporaryDatabase. Take
  // away *all* app connections, including idle clients, then restore them.
  const connected = await status(db, "SELECT current_database() AS name,inet_server_addr()::text AS host,inet_server_port() AS port");
  assert.equal(connected.name, "postgres");
  assert.equal(connected.host, "127.0.0.1/32");
  assert.equal(connected.port, Number(new URL(pg.connection("postgres")).port));
  await mod.pool.query("SELECT 1");
  await analytics.query("ALTER DATABASE postgres WITH ALLOW_CONNECTIONS false");
  try {
    const closed = await db.query("SELECT pg_terminate_backend(pid,5000) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend'");
    assert.ok(closed.rowCount > 0);
    for (let i=0; i<50 && mod.pool.totalCount; i++) await delay(20);
    assert.equal(mod.pool.totalCount, 0);
    const unavailable = await call("/auth/session", { cookie: session });
    assert.equal(unavailable.code, 503);
    assert.match(unavailable.cache, /no-store/);
    assert.equal(unavailable.changesCookie, false);
    assert.equal(unavailable.json.guest, undefined);
    assert.equal((await call("/ka/account-player-profile", { cookie: session })).code, 503);
    const changed = { ...saveProfile, body: { ...saveProfile.body, revision: saved.json.revision, profile: { ...profile, equipment: { Sword: 1 } } } };
    assert.equal((await call("/ka/account-player-profile", changed)).code, 503);
    assert.deepEqual((await call("/auth/session")).json, { authenticated: false, guest: true });
    assert.equal((await call("/ka/shared")).code, 200);
    assert.equal((await send(view("guest-with-core-offline"))).code, 200);
    assert.equal(await countEvents(analytics), count + 11);
  } finally {
    await analytics.query("ALTER DATABASE postgres WITH ALLOW_CONNECTIONS true");
  }
  assert.equal((await call("/auth/session", { cookie: session })).json.user.id, owner);
  const restored = await call("/ka/account-player-profile", { cookie: session });
  assert.deepEqual(restored.json.profile, profile);
  assert.equal(restored.json.revision, saved.json.revision);
  await save("Core DB disconnected, guest browsing and analytics survive, original session and profile recover unchanged");
  const dueRoute = "/ka/event-reminders/send-due";
  assert.equal((await call(dueRoute, { body: {} })).code, 401);
  process.env.EVENT_REMINDER_CRON_SECRET = randomUUID();
  const auth = { "x-cron-secret": process.env.EVENT_REMINDER_CRON_SECRET };
  assert.equal((await call(dueRoute, { body: {}, headers: { "x-cron-secret": "wrong" } })).code, 401);
  const mockTime = Date.parse("2030-07-01T00:00:00Z");
  globalThis.Date = class extends realDate { constructor(...args) { super(...(args.length ? args : [mockTime])); } static now() { return mockTime; } };
  const sub = { clientId: "client-one", subscriptionId: "fixture", title: "Test", offsetHours: 0, mode: "start",
    definition: { type: "gacha", event: { id: 1, title: "Test", startMonth: 7, startDay: 1, endMonth: 7, endDay: 2 } },
    channels: { telegram: true, discord: false, push: false }, targets: { telegramChatId: "123456" } };
  assert.equal((await call("/ka/event-reminders/subscriptions", { cookie: session, body: sub })).code, 200);
  const sweep = () => call(dueRoute, { body: {}, headers: auth });
  const responses = await Promise.all([sweep(), sweep()]);
  assert.equal(responses.reduce((n, r) => n + r.json.sent, 0), 1);
  assert.equal(deliveries.length, 1);
  assert.equal((await sweep()).json.sent, 0);
  assert.equal(deliveries.length, 1);
  const stored = await reminderStore();
  assert.deepEqual(stored.discordConnections,savedAccountLinks.discordConnections);
  assert.equal(stored.subscriptions.length,1);
  assert.equal(stored.subscriptions[0].sentKeys.length,1);
  globalThis.Date = realDate;
  await save("Overlapping reminder sweeps, saved keys and secret enforcement using a local messaging stub");
  // Boot an independent process image with the same stale disk copy, and a
  // temporarily unavailable state table. Advance only the test clock.
  const previousBase = base;
  const restartPath = pathToFileURL(path.resolve("dist/fixture.mjs"));
  restartPath.search = "?restart";
  let restarted, secondServer;
  let renamed = false;
  try {
    await db.query("ALTER TABLE app_state RENAME TO early_boot_outage");
    renamed = true;
    restarted = await import(restartPath.href);
    secondServer = restarted.default.listen(0,"127.0.0.1");
    await once(secondServer,"listening");
    base = "http://127.0.0.1:" + secondServer.address().port;
    assert.equal((await sweep()).code,503);
    assert.equal((await call("/ka/event-reminders/config")).code,503);
    assert.equal((await call("/ka/shared/slots", { method:"PUT", body:{data:{"stale":1}} })).code,503);
    assert.equal((await call("/ka/shared")).code,503);
    await db.query("ALTER TABLE early_boot_outage RENAME TO app_state");
    renamed = false;
    globalThis.Date = class extends realDate { constructor(...args) { super(...(args.length ? args : [mockTime])); } static now() { return mockTime; } };
    const recovered = await sweep();
    assert.equal(recovered.code,200);
    assert.equal(recovered.json.checked,1);
    assert.equal(recovered.json.sent,0);
    assert.equal(deliveries.length,1);
    assert.deepEqual(await reminderStore(),stored);
    const loadedAgain = await call("/ka/shared");
    assert.equal(loadedAgain.code,200);
    assert.ok(!JSON.stringify(loadedAgain.json).includes('"stale":1'));
  } finally {
    globalThis.Date = realDate;
    base = previousBase;
    if (renamed) await db.query("ALTER TABLE early_boot_outage RENAME TO app_state");
    secondServer?.closeAllConnections();
    if (secondServer) await new Promise(resolve => secondServer.close(resolve));
    await Promise.all([restarted?.pool.end(), restarted?.analyticsPool.end()]);
  }
  await save("Failed startup reads block stale edits, recover shared state and saved reminder keys without resending");
  const raw = JSON.parse(await readFile(path.join(api, "data/ka_shared.json")));
  const sample = Object.values(raw.equipIcons).find(x => x !== raw.equipIcons["equip:F/ Wooden Stick"]);
  const persistedIcons = async () => (await status(db, "SELECT value->'equipIcons' AS icons FROM app_state WHERE key='ka_shared_state_v1'")).icons;
  const patch = { method: "PATCH", body: { itemName: "F/ Wooden Stick", value: sample, userName: "Test" } };
  assert.equal((await call("/ka/shared/icons/equip", { ...patch, headers: { "sec-fetch-site": "cross-site" } })).code, 403);
  assert.equal((await call("/ka/shared/icons/equip", { ...patch, body: { ...patch.body, value: "https://example.invalid/icon" } })).code, 400);
  assert.deepEqual(await persistedIcons(), {});
  await db.query("ALTER TABLE app_state RENAME TO temporary_outage");
  const secondPatch = { ...patch, body: { ...patch.body, itemName: "another-test-item" } };
  const failedEdits = await Promise.all([patch,secondPatch].map(edit => call("/ka/shared/icons/equip", edit)));
  assert.deepEqual(failedEdits.map(r => r.code), [503,503]);
  await db.query("ALTER TABLE temporary_outage RENAME TO app_state");
  assert.deepEqual(await persistedIcons(), {});
  const affected = icons => Object.keys(icons).filter(k => raw.equipIcons[k] !== icons[k]);
  assert.deepEqual(affected(JSON.parse(await readFile("data/ka_shared.json")).equipIcons), []);
  assert.deepEqual((await call("/ka/shared")).json.equipIcons, {});
  await save("Invalid and cross-site edits rejected, two concurrent failed writes reverted on disk and in memory");
  const edits = [patch,secondPatch].map(edit => call("/ka/shared/icons/equip",edit));
  assert.deepEqual((await Promise.all(edits)).map(r => r.code), [200,200]);
  assert.deepEqual(Object.keys(await persistedIcons()).sort(), ["equip:F/ Wooden Stick","equip:another-test-item"]);
  const resets = [patch,secondPatch].map(edit => call("/ka/shared/icons/equip", { ...edit, body:{ ...edit.body, value:null } }));
  assert.deepEqual((await Promise.all(resets)).map(r => r.code), [200,200]);
  assert.deepEqual(await persistedIcons(), {});
  assert.deepEqual(JSON.parse(await readFile("data/ka_shared.json")).equipIcons, raw.equipIcons);
  await save("Simultaneous uploads and resets after recovery preserve the original icon collection");
  fixture = await makeFixture({
    api: async (req, res, name) => {
      if (name !== "/ka-api/ka/shared/icons/equip" && name !== "/ka-api/ka/shared") return false;
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const body = Buffer.concat(parts);
      const response = await originalFetch(base + name, { method: req.method, headers: { "content-type": "application/json" }, body: body.length ? body : undefined });
      const bytes = await response.text();
      if (req.method === "PATCH") events.push({ status: response.status, bytes: body.length });
      res.writeHead(response.status, { "content-type": "application/json" });
      res.end(bytes);
      return true;
    },
  });
  browser = await chromium.launch(launchOptions("chromium"));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await isolate(context, fixture);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem("ka_username", "Test fixture"));
  await page.goto(fixture.candidate + "/equipment-stats");
  await page.waitForFunction(ready);
  await page.getByPlaceholder("Search equipment...").fill("Wooden Stick");
  const row = page.locator("tr").filter({ hasText: "Wooden Stick" }).first();
  await row.locator('input[type="file"]').first().setInputFiles({
    name: "test.png", mimeType: "image/png", buffer: Buffer.from(sample.split(",")[1], "base64"),
  });
  await page.waitForFunction(() => localStorage.getItem("ka_uploaded_icon:equip:F/ Wooden Stick") === "Test fixture", null, { timeout: 10000 });
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 200);
  assert.ok(events[0].bytes < 100000);
  const readIcons = async () => (await call("/ka/shared")).json.equipIcons;
  const icons = await readIcons();
  assert.equal(icons["equip:F/ Wooden Stick"], sample);
  assert.deepEqual(await persistedIcons(), { "equip:F/ Wooden Stick": sample });
  const original = JSON.parse(await readFile("data/ka_shared.json")).equipIcons;
  assert.deepEqual(Object.keys(original).filter(name => original[name] !== raw.equipIcons[name]), ["equip:F/ Wooden Stick"]);
  assert.equal(Object.keys(original).length, Object.keys(raw.equipIcons).length);
  assert.ok(!JSON.stringify(icons).includes("static-v/"));
  await row.getByTitle("Edit icon").first().evaluate(button => button.click());
  await row.getByTitle("Remove icon").first().evaluate(button => button.click());
  await page.waitForFunction(() => !localStorage.getItem("ka_uploaded_icon:equip:F/ Wooden Stick"), null, { timeout: 10000 });
  assert.equal(events[1].status, 200);
  assert.deepEqual(JSON.parse(await readFile("data/ka_shared.json")).equipIcons, raw.equipIcons);
  assert.equal((await readIcons())["equip:F/ Wooden Stick"], undefined);
  assert.deepEqual(await persistedIcons(), {});
  assert.deepEqual(errors, []);
  report.icon = { originalBytes: Buffer.byteLength(JSON.stringify(raw.equipIcons)), edits: events, aliases: Object.keys(raw.equipIcons).length };
  await save("Browser to real local API equipment icon upload, reset and preservation of every other alias");
  report.status = "passed";
  await save();
} catch (error) {
  globalThis.Date = realDate;
  report.status = "failed";
  report.error = error.message.slice(0, 360);
  await save();
  throw error;
} finally {
  globalThis.Date = realDate;
  globalThis.fetch = originalFetch;
  await browser?.close();
  await fixture?.close();
  await mf?.dispose();
  server?.closeAllConnections();
  if (server) await new Promise(resolve => server.close(resolve));
  await Promise.all([mod?.pool.end(), mod?.analyticsPool.end()]);
  process.chdir(originalCwd);
  await pg.close();
}
