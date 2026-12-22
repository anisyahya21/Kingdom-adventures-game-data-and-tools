import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { availableParallelism, freemem } from "node:os";
import path from "node:path";
import { engines, phoneContext, reportPrefix } from "./migration-browsers.mjs";
import { dist } from "./release-assets.mjs";
import { makeFixture, isolate, launchOptions, ready, mapReady } from "./migration-local.mjs";

const selected = process.argv.slice(2);
const started = Date.now();
const file = path.join(dist, reportPrefix + (selected.length ? "cutover-subset.json" : "cutover-check.json"));
const report = { status: "running", checks: [], failures: [] };
const jobs = ["media","full"].flatMap(mode => Object.entries(engines).map(([engine, browserType]) => ({ mode, engine, browserType })));
const configured = Number(process.env.KA_CUTOVER_WORKERS ?? 4);
assert.ok(Number.isInteger(configured) && configured > 0);
report.parallel = Math.max(1, Math.min(jobs.length, configured, Math.floor(availableParallelism() * 0.6),
  Math.floor((freemem() / (2 ** 30) - 4.5) / 0.85)));
let writes = Promise.resolve();
const lists = [
  ["catalog", "/item-sources", 18],
  ["calendar", "/weekly-conquest?view=calendar", 16],
  ["prizes", "/gacha-events", 24],
  ["notifications", "/player-profile?tab=notifications", 12],
];
const scenarios = ["stalled", "map-stalled", "map-corrupt", "api-offline", "api-stalled", "weekly", "offline", "storage", "styles", "integrity", "progressive", "manual", "rewards", "monsters", "cache"];
const need = (name, mode) => (!selected.length || selected.includes(name))
  && !(mode === "media" && ["styles","integrity"].includes(name))
  && !(mode === "full" && ["manual"].includes(name));
const count = ["media","full"].reduce((n, m) => n + scenarios.filter(t => need(t,m)).length, 0);
report.total = Object.keys(engines).length * count;
assert.ok(report.total > 0);
async function save() {
  report.completed = report.checks.length + report.failures.length;
  report.percent = Math.round(report.completed * 1000 / report.total) / 10;
  report.elapsedSeconds = (Date.now() - started) / 1000;
  report.estimatedSecondsLeft = report.completed ? (report.total-report.completed)*report.elapsedSeconds/report.completed : null;
  const json = JSON.stringify(report,null,2);
  writes = writes.then(() => writeFile(file, json));
  await writes;
}

const listCount = (kind) => {
  const pattern = kind === "catalog" ? /Showing (\d+) of \d+ entries/
    : kind === "prizes" ? /(\d+) of \d+ prizes/
    : kind === "calendar" ? /(?:Showing )?(\d+)(?: of \d+)? events/
    : /(\d+) of \d+ events/;
  return Number(document.body.innerText.match(pattern)?.[1] || 0);
};

async function progressive(page, base, manual) {
  const steps = {};
  if (manual) await page.addInitScript(() => { delete window.IntersectionObserver; });
  for (const [kind, path, size] of lists) {
    await page.goto(base + path, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(ready);
    if (kind === "calendar") await page.getByRole("button", { name: "All Events", exact: true }).click();
    const more = page.getByRole("button", { name: /^Show more( entries| events)?$/ }).first();
    await more.waitFor({ state: "attached" });
    const counts = [await page.evaluate(listCount,kind)];
    assert.ok(counts[0] > 0, "Empty " + kind + " before scroll");
    for (let i=0; i<(manual ? 1 : 3); i++) {
      if (!await more.count()) break;
      const before = counts.at(-1);
      if (manual) await more.press("Enter");
      else await more.scrollIntoViewIfNeeded();
      const until = Date.now() + 7000;
      let after = before;
      do {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
        after = await page.evaluate(listCount, kind);
      } while (after <= before && Date.now() < until);
      assert.ok(after > before && after <= before + size, kind + " was " + before + ", then " + after);
      counts.push(after);
    }
    assert.ok(counts.length >= 2);
    steps[kind] = counts;
  }
  return steps;
}

async function rewards(page, base) {
  await page.goto(base + "/map-rewards", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(ready);
  const grid = page.getByRole("region", { name: "Scrollable reward tiles" });
  const tiles = grid.getByRole("button");
  const count = await tiles.count();
  assert.ok(count >= 100);
  const before = await grid.locator("canvas").count();
  const row = tiles.last();
  const size = await grid.evaluate(el => [el.scrollWidth, el.scrollHeight]);
  await row.scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  await row.click();
  const modal = page.getByRole("dialog", { name: "Area rewards" });
  await modal.waitFor();
  assert.match(await modal.innerText(), /Level|Lv/i);
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  // Radix dispatches onCloseAutoFocus from a timer after the dialog unmounts.
  // Require the exact tile to regain focus before proceeding or scrolling.
  await page.waitForFunction(el => el === document.activeElement, await row.elementHandle(), { timeout: 1000 });
  assert.equal(await row.evaluate(el => document.activeElement === el), true);
  // Exercise all rows, including the horizontally hidden side of the map.
  const positions = await grid.evaluate(el => {
    const b = el.getBoundingClientRect();
    return { top: scrollY + b.top, height: b.height };
  });
  for (let y=0; y<positions.height+400; y+=400) {
    await grid.evaluate((el,top) => { scrollTo(0,top); el.scrollLeft = 0; }, positions.top+y);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await grid.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  await page.waitForFunction(() => {
    const canvases = [...document.querySelectorAll('[aria-label="Scrollable reward tiles"] canvas')];
    return canvases.length > 10 && canvases.every(c => c.getContext("2d").getImageData(0,0,c.width,c.height).data.some(value => value));
  });
  await page.waitForLoadState("networkidle");
  const after = await grid.locator("canvas").count();
  const remaining = await grid.evaluate(el => [...el.querySelectorAll("img")].filter(i => !i.complete || !i.naturalWidth).length);
  assert.equal(remaining, 0);
  assert.ok(after > before);
  assert.deepEqual(await grid.evaluate(el => [el.scrollWidth, el.scrollHeight]), size);
  return { tiles: count, before, after, broken: remaining, stableSize: size, detailsAndFocus: true };
}

async function monsters(page, base) {
  await page.goto(base + "/monsters", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(ready);
  const search = page.getByPlaceholder("Search monsters, biomes, caves or dropped items");
  const all = page.locator('[id^="monster-"]:has(details)');
  const count = await all.count();
  assert.ok(count >= 130);
  assert.equal(await all.locator('details input[type="number"]').count(), 0);
  await search.fill("Skullene");
  const card = page.locator('[id^="monster-"]:visible').filter({ hasText: "Skullene" }).first();
  const stats = card.locator("details").filter({hasText: "Stats by level"});
  const summary = stats.locator("summary");
  const baseline = await stats.locator("p").textContent();
  await summary.click();
  const field = stats.getByRole("spinbutton");
  await field.waitFor();
  const values = await stats.locator("dd").allTextContents();
  assert.equal(values.length, 7);
  for (const n of values) assert.ok(baseline.includes(n));
  await field.fill("100");
  assert.notDeepEqual(await stats.locator("dd").allTextContents(), values);
  await summary.click();
  await search.fill("zz-no-such-monster-zz");
  assert.equal(await all.locator("details:visible").count(), 0);
  await search.fill("");
  await summary.click();
  assert.equal(await field.inputValue(), "100");
  const egg = card.locator("details").filter({hasText:"Hatching:"});
  const points = await egg.locator("p").last().textContent();
  await egg.locator("summary").click();
  const bands = egg.locator("dd");
  await bands.first().waitFor();
  assert.equal(await bands.count(), 4);
  for (const range of await bands.allTextContents()) assert.ok(points.includes(range));
  assert.ok((await egg.getByRole("link").getAttribute("href")).includes("pet=Skullene"));
  await card.getByRole("button", { name: /XP per kill/ }).click();
  await card.getByLabel("Area level").waitFor();
  return { count, stats: values.length, storedLevel: 100, bands: 4, xp: true };
}

async function check(browser, engine, fixture, name) {
  const { candidate: base, mirror, mode, logs } = fixture;
  const start = logs.length;
  const held = [];
  let injected = 0;
  const context = await browser.newContext({
    ...phoneContext(browser), serviceWorkers: name === "offline" ? "allow" : "block",
  });
  // Browser routing disables caching. For the Chrome cache check use the
  // launch-time loopback DNS boundary and CDP's HTTPS request block instead.
  if (name !== "cache" || engine !== "chromium") await isolate(context, fixture);
  const page = await context.newPage();
  const details = {};
  const errors = [];
  const navigations = [];
  const retryModules = [];
  page.on("pageerror", e => {
    // WebKit reports the browser's deliberate SRI rejection as a page
    // error. The injected module itself must never run.
    if (engine === "webkit" && name === "integrity" && injected &&
        e.message === "Cannot load script due to integrity mismatch") {
      details.integrityRejections = (details.integrityRejections ?? 0) + 1;
    } else errors.push(e.message.slice(0,200));
  });
  page.on("request", r => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) navigations.push(r.url());
    if (navigations.length > 1 && r.url().startsWith(fixture.mirror + "/assets/") && r.url().endsWith(".js")) {
      retryModules.push(r.url());
    }
  });
  page.on("response", r => {
    const u = new URL(r.url());
    if (name === "api-offline" && r.status() === 503 && /^\/(?:ka-api|api)\//.test(u.pathname)) return;
    if (r.status() >= 400 && u.origin === base) errors.push(r.status() + " " + u.pathname);
  });
  page.setDefaultTimeout(20000);
  try {
    if (name === "stalled" || name === "styles" || name === "map-stalled") {
      fixture.intercept = (pathname, response) => {
        if (name === "styles" && !pathname.endsWith(".css")) return false;
        if (name === "map-stalled") {
          if (!pathname.startsWith("/static-v/") && !pathname.endsWith(".txt")) return false;
          if (!/\.(?:png|webp|jpg|svg)$/.test(pathname)) {
            response.writeHead(200, { "Content-Type": "application/octet-stream" });
            response.write("interrupted");
            details.partialBodies = (details.partialBodies ?? 0) + 1;
          }
        }
        injected++;
        held.push(response);
        return true;
      };
    } else if (name === "map-corrupt") {
      fixture.intercept = (pathname,response) => {
        if (!pathname.startsWith("/static-v/map-sprites/")) return false;
        injected++;
        response.writeHead(200, { "Content-Type":"application/octet-stream" });
        response.end("damaged");
        return true;
      };
    } else if (name === "integrity") {
      fixture.intercept = (pathname, response) => {
        if (!/\/assets\/index-[\w-]+\.js$/.test(pathname)) return false;
        injected++;
        response.writeHead(200, { "Content-Type": "text/javascript" });
        response.end('throw Error("Corrupt entrypoint executed");');
        return true;
      };
    } else if (name === "offline") {
      fixture.fail = () => { injected++; return true; };
    } else if (name === "storage") {
      await page.addInitScript(() => {
        Object.defineProperty(window,"sessionStorage",{ get() { throw new DOMException("Storage denied", "SecurityError"); } });
      });
    }
    if (name === "map-stalled") {
      await page.goto(base + "/world-map-v2", {waitUntil:"commit"});
      await page.waitForFunction(ready);
      await page.waitForFunction(mapReady,null,{timeout:35000});
      const fallbacks = logs.slice(start).filter(l => l.kind === "candidate" && l.name.startsWith("/static-v/"));
      assert.ok(fallbacks.some(l => l.name.includes("/map-sprites/")), "No local sprite recovery");
      assert.ok(fallbacks.some(l => l.name.endsWith("/map_160_160.bin")));
      assert.ok(details.partialBodies > 0, "No partial map responses");
      assert.equal(navigations.length, 1);
      Object.assign(details, { injected, local: fallbacks.length, canvas: true, navigations: navigations.length });
    } else if (name === "map-corrupt") {
      await page.goto(base + "/world-map-v2", {waitUntil:"domcontentloaded"});
      await page.waitForFunction(ready);
      await page.waitForFunction(mapReady);
      await page.waitForLoadState("networkidle");
      assert.equal(injected,1);
      const individual = logs.slice(start).filter(l => l.name.includes("/world-assets/") && l.name.endsWith(".png"));
      assert.ok(individual.length >= 180);
      assert.equal(navigations.length,1);
      Object.assign(details, { injected, individual: individual.length, canvas:true, navigations:navigations.length });
    } else if (name === "weekly") {
      await page.clock.setFixedTime(new Date("2026-12-22T10:00:00Z"));
      await page.goto(base + "/", {waitUntil:"domcontentloaded"});
      await page.waitForFunction(ready);
      await page.getByRole("button",{name:"Show Weekly Conquest timer"}).click();
      const card = page.locator('a[href="/weekly-conquest"]').filter({has:page.locator("h3")}).first();
      await card.waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('a[href="/weekly-conquest"]')].some(a =>
        a.querySelector("h3") && !/Loading|Unavailable|Unable to load/i.test(a.innerText) && /\d/.test(a.innerText)));
      const downloaded = logs.slice(start).filter(r=>r.kind==="mirror" && /weekly-conquest-(lookup|schedule)-.*\.txt$/.test(r.name));
      assert.equal(downloaded.length,2);
      details.timer = await card.innerText();
    } else if (name === "api-offline" || name === "api-stalled") {
      const copies = {
        ka_player_profile_v1: JSON.stringify({ version:1, equipment:{"F/ Wooden Stick":12}, characters:[], valuables:{} }),
        "ka_player_profile_account_data_v1:fixture": JSON.stringify({ version:1, equipment:{"F/ Wooden Stick":27}, characters:[], valuables:{} }),
      };
      await context.addCookies([{ name:"ka_session", value:"fixture", url:base, httpOnly:true }]);
      fixture.api = (_req,response) => {
        injected++;
        if (name === "api-stalled") held.push(response);
        else {
          response.writeHead(503, { "Content-Type":"application/json" });
          response.end('{"error":"Temporary fixture outage"}');
        }
        return true;
      };
      await page.goto(base + "/", {waitUntil:"domcontentloaded"});
      await page.waitForFunction(ready);
      await page.evaluate(values => {
        for (const [k,v] of Object.entries(values)) localStorage.setItem(k,v);
      }, copies);
      const pages = ["/monsters","/world-map-v2","/equipment-stats","/player-profile"];
      for (const path of pages) {
        await page.goto(base + path, { waitUntil:"domcontentloaded" });
        await page.waitForFunction(ready);
        if (path === "/monsters") {
          await page.getByPlaceholder("Search monsters, biomes, caves or dropped items").fill("Skullene");
          await page.locator('[id^="monster-"]:visible').filter({ hasText: "Skullene" }).first().waitFor();
        }
        if (path === "/world-map-v2") {
          await page.waitForFunction(mapReady);
        }
        if (path === "/equipment-stats") {
          await page.getByPlaceholder("Search equipment...").fill("Wooden Stick");
          const item = page.getByRole("button", { name: /Wooden Stick/ }).first();
          await item.click();
          assert.equal(await item.getAttribute("title"), "Click to collapse");
        }
        if (name === "api-offline") await page.waitForLoadState("networkidle");
        else {
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
          assert.ok(held.some(r => !r.destroyed && !r.writableEnded), "Expected an unanswered request");
        }
        assert.deepEqual(await page.evaluate(keys =>
          Object.fromEntries(keys.map(k => [k,localStorage.getItem(k)])),Object.keys(copies)),copies);
      }
      assert.ok(injected >= pages.length);
      assert.ok((await context.cookies(base)).some(c => c.name === "ka_session" && c.value === "fixture"));
      Object.assign(details, { injected, pages:["/",...pages], preservedCopies:2, preservedCookie:true });
    } else if (name === "manual" || name === "progressive") {
      details.counts = await progressive(page, base, name === "manual");
    } else if (name === "rewards") {
      Object.assign(details, await rewards(page, base));
    } else if (name === "monsters") {
      Object.assign(details, await monsters(page, base));
    } else if (name === "cache") {
      if (engine === "chromium") {
        const cdp = await context.newCDPSession(page);
        await cdp.send("Network.enable");
        await cdp.send("Network.setBlockedURLs", { urls: ["https://*", "wss://*"] });
      } else {
        // Firefox and WebKit stay inside the local fixture through browser
        // routing. Routed requests are verified separately, never counted
        // as proof of cache hits.
        details.browserRouting = true;
      }
      const open = async () => {
        const offset = logs.length;
        await page.goto(base + "/eggs", {waitUntil:"domcontentloaded"});
        await page.waitForFunction(ready);
        await page.waitForLoadState("networkidle");
        return logs.slice(offset).filter(l => /^\/(?:static-v|assets)\//.test(l.name)).length;
      };
      details.cold = await open();
      details.returnVisit = await open();
      assert.ok(details.cold > 5);
      if (engine === "chromium") assert.ok(details.returnVisit < details.cold / 2);
    } else {
      const now = Date.now();
      await page.goto(base + "/", { waitUntil: "commit" });
      await page.waitForFunction(ready, null, { timeout: 29000 });
      details.readyMs = Date.now() - now;
      // The app must be usable while all external asset requests are still stuck.
      await page.getByRole("button", { name: "Search site", exact: true }).click({timeout:6000});
      await page.locator("#site-search-panel").waitFor({ timeout: 5000 });
      await page.getByRole("textbox", { name: "Search site", exact: true }).fill("Wizard");
      const firstJob = page.locator("#site-search-panel").getByRole("button").filter({hasText:/Job Database/}).first();
      await firstJob.getByText("Wizard", {exact:true}).waitFor({timeout:6000});
      details.searchUsable = true;
      if (name === "stalled" || name === "styles") {
        assert.ok(held.length > 0);
        fixture.intercept = undefined;
        for (const res of held) if (!res.destroyed) { res.statusCode = 503; res.end(); }
      }
      if (name !== "storage") assert.ok(injected > 0, "No error injected");
      await page.waitForLoadState("networkidle");
      const style = await page.evaluate(() => [...document.styleSheets].some(sheet => sheet.href?.includes("/assets/")));
      assert.ok(style, "No styles after recovery");
      assert.ok(navigations.length <= 2);
      if (name === "stalled") assert.equal(navigations.length, mode === "media" ? 1 : 2);
      if (mode === "full" && name === "stalled") assert.deepEqual(retryModules, [], "Stalled modules requested again on local retry");
      if (mode === "full" && name === "storage") assert.ok(!logs.slice(start).some(r => r.kind === "mirror" && r.name.endsWith(".js")));
      if (name === "offline" && engine === "chromium") {
        await page.waitForFunction(async () => !!(await navigator.serviceWorker?.getRegistration())?.active);
        details.worker = await page.evaluate(async () => (await navigator.serviceWorker.ready).active.scriptURL);
        assert.equal(details.worker, base + "/event-reminder-sw.js");
      }
      details.navigations = navigations.length;
      details.injected = injected;
    }
    const mirrored = logs.slice(start).filter(l => l.kind === "mirror");
    assert.ok(mirrored.length > 0 || name === "storage");
    assert.ok(mirrored.every(l => l.method === "GET" && !l.cookie));
    if (mode === "media") assert.ok(mirrored.every(l => !/\.(?:css|js)$/.test(l.name)));
    assert.deepEqual(errors, []);
    return details;
  } finally {
    fixture.fail = () => false;
    fixture.intercept = undefined;
    fixture.api = undefined;
    for (const res of held) if (!res.destroyed && !res.writableEnded) res.destroy();
    // Close the tab explicitly before removing its Firefox user context.
    try { await page.close(); } finally { await context.close(); }
  }
}

async function run() {
  for (let job; (job = jobs.shift());) {
    const { mode, engine, browserType } = job;
    const fixture = await makeFixture({ mode, verifiedFingerprint: report.fingerprint });
    try {
      report.fingerprint ??= fixture.manifest.fingerprint;
      assert.equal(report.fingerprint, fixture.manifest.fingerprint);
      const browser = await browserType.launch(launchOptions(engine));
      try {
        for (const name of scenarios.filter(t => need(t,mode))) {
          try {
            const details = await check(browser,engine,fixture,name);
            report.checks.push({ engine, mode, name, ...details });
          } catch(error) {
            report.failures.push({ engine,mode,name, message: error.message.slice(0,360), line: error.stack.split("\n").find(x => x.includes("at "))?.trim() });
          }
          await save();
          console.log(report.completed + "/" + report.total, mode, engine, name, report.failures.length + " failures");
        }
      } finally { await browser.close(); }
    } finally { await fixture.close(); }
  }
}
await save();
await Promise.all(Array.from({ length:report.parallel },run));
report.status = report.failures.length ? "failed" : "passed";
await save();
if (report.failures.length) {
  console.error(JSON.stringify(report.failures));
  process.exitCode = 1;
}
