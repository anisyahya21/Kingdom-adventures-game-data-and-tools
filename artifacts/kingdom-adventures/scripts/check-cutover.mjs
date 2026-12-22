import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, firefox } from "playwright-core";
import { dist } from "./release-assets.mjs";
import { makeFixture, isolate, launchOptions, ready } from "./migration-local.mjs";

const engines = { chromium, firefox };
const selected = process.argv.slice(2);
const started = Date.now();
const file = path.join(dist, selected.length ? "cutover-subset.json" : "cutover-check.json");
const report = { status: "running", checks: [], failures: [] };
const lists = [
  ["catalog", "/item-sources", 18],
  ["calendar", "/weekly-conquest?view=calendar", 16],
  ["prizes", "/gacha-events", 24],
  ["notifications", "/player-profile?tab=notifications", 12],
];
const scenarios = ["stalled", "offline", "storage", "styles", "integrity", "progressive", "manual", "rewards", "monsters", "cache"];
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
  await writeFile(file, JSON.stringify(report,null,2));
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
    viewport: { width: 390, height: 844 }, serviceWorkers: name === "offline" ? "allow" : "block",
  });
  // Browser routing disables caching. For the Chrome cache check use the
  // launch-time loopback DNS boundary and CDP's HTTPS request block instead.
  if (name !== "cache" || engine !== "chromium") await isolate(context, fixture);
  const page = await context.newPage();
  const errors = [];
  const navigations = [];
  page.on("pageerror", e => errors.push(e.message.slice(0,200)));
  page.on("request", r => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) navigations.push(r.url()); });
  page.on("response", r => {
    const u = new URL(r.url());
    if (r.status() >= 400 && u.origin === base) errors.push(r.status() + " " + u.pathname);
  });
  page.setDefaultTimeout(20000);
  const details = {};
  try {
    if (name === "stalled" || name === "styles") {
      fixture.intercept = (pathname, response) => {
        if (name === "styles" && !pathname.endsWith(".css")) return false;
        injected++;
        held.push(response);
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
    if (name === "manual" || name === "progressive") {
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
        // Use the real Firefox cache too, with browser-provided offline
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
      await page.locator("#site-search-panel").getByRole("button").filter({hasText:"Wizard"}).first().waitFor({timeout:6000});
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
    for (const res of held) if (!res.destroyed && !res.writableEnded) res.destroy();
    await context.close();
  }
}

await save();
for (const mode of ["media","full"]) {
  const fixture = await makeFixture({ mode });
  report.fingerprint ??= fixture.manifest.fingerprint;
  assert.equal(report.fingerprint, fixture.manifest.fingerprint);
  try {
    for (const [engine, browserType] of Object.entries(engines)) {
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
    }
  } finally { await fixture.close(); }
}
report.status = report.failures.length ? "failed" : "passed";
await save();
if (report.failures.length) {
  console.error(JSON.stringify(report.failures));
  process.exitCode = 1;
}
