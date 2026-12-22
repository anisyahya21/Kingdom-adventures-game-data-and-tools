import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { dist } from "./release-assets.mjs";
import { makeFixture, launchOptions, ready, routes } from "./migration-local.mjs";

// Measure one phone at a time. Parallel browsers compete for CPU, disk and
// bandwidth and make the before/after comparison meaningless.
const custom = process.argv.slice(2);
const pages = custom.length ? custom : ["/", "/equipment-stats", "/jobs", "/monsters", "/eggs",
  "/weekly-conquest", "/world-map-v2", "/map-rewards", "/icon-library"];
const runs = Number(process.env.KA_BENCH_RUNS || 3);
const modes = (process.env.KA_BENCH_MODES || "control,candidate").split(",");
const releaseMode = process.env.KA_BENCH_RELEASE || "full";
const label = process.env.KA_BENCH_LABEL || "migration";
assert.ok(Number.isInteger(runs) && runs >= 1 && runs <= 10);
assert.ok(pages.every(p => routes.includes(p)) && modes.every(v => ["control","candidate"].includes(v)));
assert.match(label, /^[a-z0-9-]+$/);
const output = path.join(dist, label + "-benchmark.json");
const conditions = {
  viewport: { width: 390, height: 844 }, cpu: 6,
  network: { latency: 120, downloadThroughput: 1048576, uploadThroughput: 262144, offline: false },
  api: "Anonymous loopback fixture. No third-party images, tracking or service workers.",
  protocol: "HTTP/1.1 with gzip. Real CDNs can multiplex requests. GPU and RAM are not throttled.",
};
const preflight = await makeFixture({ mode: releaseMode });
await preflight.close();
const started = Date.now();
const report = { conditions, releaseMode, fingerprint: preflight.manifest.fingerprint, status: "running",
  total: runs * pages.length * modes.length, completed: 0, records: [], summaries: [] };
const median = values => {
  const sorted = values.filter(x => Number.isFinite(x)).sort((a,b) => a - b);
  return sorted.length ? Math.round((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2) : null;
};
async function save() {
  report.elapsedSeconds = (Date.now() - started) / 1000;
  report.completed = report.records.length;
  report.percent = Math.round(1000 * report.completed / report.total) / 10;
  report.ratePerMinute = report.completed * 60 / Math.max(0.1, report.elapsedSeconds);
  report.estimatedSecondsLeft = report.completed ? (report.total - report.completed) * report.elapsedSeconds / report.completed : null;
  await writeFile(output, JSON.stringify(report, null, 2));
}
let browser;
async function measure(route, mode, run) {
  // Distinct ports prevent late requests from a closed tab being credited to
  // the next sample. Neither variant inherits warmed server-side gzip caches.
  const fixture = await makeFixture({ mode: releaseMode, verifiedFingerprint: report.fingerprint });
  assert.equal(fixture.manifest.fingerprint, report.fingerprint);
  const context = await browser.newContext({ viewport: conditions.viewport, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  try {
    await context.addInitScript(() => {
      performance.setResourceTimingBufferSize(3000);
      window.kaTiming = { lcp: 0, tasks: [] };
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) window.kaTiming.lcp = entry.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) window.kaTiming.tasks.push(entry.duration);
      }).observe({ type: "longtask", buffered: true });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(75000);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    // All fixtures are HTTP loopback. DNS is also restricted at Chrome launch.
    await cdp.send("Network.setBlockedURLs", { urls: ["https://*", "wss://*"] });
    await cdp.send("Network.emulateNetworkConditions", conditions.network);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: conditions.cpu });
    const errors = [];
    const pending = new Set();
    let activeAt = Date.now();
    page.on("request", r => {
      if (r.url().startsWith("http://")) {
        pending.add(r);
        activeAt = Date.now();
      }
    });
    const finished = request => {
      if (pending.delete(request)) activeAt = Date.now();
    };
    page.on("requestfinished", finished);
    page.on("requestfailed", finished);
    page.on("pageerror", e => errors.push(e.message.slice(0, 200)));
    page.on("response", r => {
      if (r.status() >= 400 && r.url().startsWith("http://")) errors.push(r.status() + " " + r.url());
    });
    await page.goto(fixture[mode] + route, { waitUntil: "commit" });
    await page.waitForFunction(ready);
    const routeMs = await page.evaluate(() => Math.round(performance.now()));
    if (route === "/world-map-v2") {
      await page.waitForFunction(() => {
        const c = document.querySelector('canvas[aria-label="Engine driven map renderer canvas"]');
        if (!c?.width) return false;
        const pixels = c.getContext("2d").getImageData(0,0,c.width,c.height).data;
        for (let i = 3; i < pixels.length; i += 512) if (pixels[i]) return true;
        return false;
      });
    }
    if (route === "/icon-library") {
      await page.frameLocator('iframe[title="Icon name library"]').locator("#searchInput").waitFor();
    }
    const usableMs = await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(Math.round(performance.now()))))));
    // Loaders can start another phase after the browser first signalled idle.
    // Account for those requests before closing this context and starting the next.
    const limit = Date.now() + 75000;
    while (pending.size || Date.now() - activeAt < 700) {
      if (Date.now() > limit) throw Error("Resources did not settle on " + route);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const metrics = await page.evaluate(() => {
      const tasks = window.kaTiming.tasks;
      const resources = performance.getEntriesByType("resource").filter(e => e.responseEnd && e.name.startsWith("http://"));
      const visible = [...document.images].filter(el => {
        const rect = el.getBoundingClientRect();
        return rect.top < innerHeight && rect.bottom > 0 && rect.left < innerWidth && rect.width;
      });
      return {
        lcpMs: Math.round(window.kaTiming.lcp),
        fcpMs: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0),
        maxTaskMs: Math.round(Math.max(0, ...tasks)), blockingMs: Math.round(tasks.reduce((n,x) => n + Math.max(x-50,0),0)),
        lastResourceMs: Math.round(Math.max(0, ...resources.map(x => x.responseEnd))),
        brokenVisible: visible.filter(el => el.complete && !el.naturalWidth).length,
      };
    });
    const requests = fixture.logs.slice();
    assert.ok(requests.every(x => x.kind === mode || (mode === "candidate" && x.kind === "mirror")),
      "Request from a different run. Isolate " + route);
    const primaryStatic = requests.filter(x => x.kind === "candidate" && /^\/(?:assets|static-v)\//.test(x.name)).map(x => x.name);
    const primary = requests.filter(r => r.kind !== "mirror").length;
    const bytes = requests.reduce((n,x) => n + (x.bytes || 0), 0);
    const primaryBytes = requests.reduce((n,x) => n + (x.kind !== "mirror" ? x.bytes || 0 : 0), 0);
    let searchPaintMs;
    if (route === "/" || route === "/monsters") {
      searchPaintMs = await page.evaluate(async () => {
        const start = performance.now();
        const button = document.querySelector('button[aria-label="Search site"]');
        if (!button) throw Error("Search is unavailable");
        button.click();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (!document.querySelector("#site-search-panel")) throw Error("Search did not open");
        return Math.round(performance.now() - start);
      });
    }
    assert.equal(metrics.brokenVisible, 0);
    assert.deepEqual(errors, []);
    if (mode === "candidate") assert.ok(requests.length > primary);
    return { route, mode, run, routeMs, usableMs, searchPaintMs, ...metrics,
      primary, primaryStatic, mirror: requests.length - primary, bytes, primaryBytes };
  } finally {
    await context.close();
    await fixture.close();
  }
}
try {
  browser = await chromium.launch(launchOptions("chromium"));
  report.browser = browser.version();
  if (process.env.KA_BENCH_RESUME === "1") {
    const saved = JSON.parse(await readFile(output));
    assert.equal(saved.fingerprint, report.fingerprint);
    assert.equal(saved.releaseMode, report.releaseMode);
    assert.equal(saved.browser, report.browser);
    assert.deepEqual(saved.conditions, conditions);
    report.records = saved.records.filter(r => pages.includes(r.route) && modes.includes(r.mode) && r.run <= runs);
  }
  await save();
  for (let run = 1; run <= runs; run++) {
    for (const [i, route] of pages.entries()) {
      for (const mode of ((run + i) % 2 ? modes : [...modes].reverse())) {
        if (report.records.some(r => r.run === run && r.route === route && r.mode === mode)) continue;
        const record = await measure(route, mode, run);
        report.records.push(record);
        await save();
        console.log(report.completed + "/" + report.total, route, mode, record.usableMs, record.primary, record.bytes);
      }
    }
  }
  for (const route of pages) for (const mode of modes) {
    const observations = report.records.filter(r => r.route === route && r.mode === mode);
    const keys = ["routeMs","usableMs","lcpMs","fcpMs","maxTaskMs","blockingMs","lastResourceMs","searchPaintMs","primary","mirror","bytes","primaryBytes"];
    report.summaries.push({ route, mode, n: observations.length,
      ...Object.fromEntries(keys.map(k => [k, median(observations.map(x => x[k]))])) });
  }
  report.status = "passed";
  await save();
} catch (error) {
  report.status = "failed";
  report.error = error.message.slice(0, 300);
  await save();
  throw error;
} finally {
  await browser?.close();
}
