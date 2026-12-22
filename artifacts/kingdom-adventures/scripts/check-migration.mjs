import assert from "node:assert/strict";
import { availableParallelism, freemem } from "node:os";
import { readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { chromium, firefox } from "playwright-core";
import { dist, checkedOrigin, verifyMirror, makeRelease } from "./release-assets.mjs";
import { root, makeFixture, isolate, launchOptions, ready, routes } from "./migration-local.mjs";

const engines = { chromium, firefox };
const testRoutes = process.argv.slice(2);
const full = testRoutes.length === 0;
const selected = full ? routes : testRoutes;
const cores = availableParallelism();
const parallel = Math.max(1, Math.min(8, Math.floor(cores * 0.6), Math.floor((freemem() / (2 ** 30) - 4.5) / 0.8)));
const checks = [];
const results = [];
const errors = [];
const started = Date.now();
const file = path.join(dist, full ? "migration-check.json" : "migration-subset.json");
const engineList = process.env.KA_TEST_ENGINES?.split(",") ?? Object.keys(engines);
const total = selected.length * engineList.length;
let writes = Promise.resolve();
async function save(status) {
  const elapsed = (Date.now() - started) / 1000;
  const snapshot = JSON.stringify({ status, parallel, total, completed: results.length,
    elapsed, pagesPerSecond: results.length / elapsed,
    etaSeconds: results.length ? (total - results.length) * elapsed / results.length : null,
    checks, errors, results }, null, 2);
  writes = writes.then(() => writeFile(file, snapshot));
  await writes;
}

async function inspect(browser, engine, fixture, route, variant, expectFailure = false) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await isolate(context, fixture);
  // Use two distinct sites, as with vercel.app and pages.dev.
  await context.addCookies([{ name: "ka_session", value: "local-only", url: fixture[variant], httpOnly: true }]);
  const page = await context.newPage();
  const failures = [];
  const requests = [];
  page.on("pageerror", e => failures.push(e.message.slice(0, 230)));
  page.on("request", r => {
    const u = new URL(r.url());
    if (["localhost", "127.0.0.1"].includes(u.hostname)) requests.push({ p: u.pathname, remote: u.origin === fixture.mirror });
  });
  page.on("response", r => {
    const u = new URL(r.url());
    if (r.status() >= 400 && ["localhost", "127.0.0.1"].includes(u.hostname) &&
        !(expectFailure && u.origin === fixture.mirror)) failures.push(r.status() + " " + u.pathname);
  });
  const result = { engine, route, variant, failures };
  try {
    page.setDefaultTimeout(route === "/playthrough-guide" ? 60000 : 20000);
    await page.goto(fixture[variant] + route, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(ready);
    await page.waitForLoadState("networkidle");
    if (["/world-map-v2", "/world-builder"].includes(route)) {
      await page.waitForFunction(() => {
        const c = document.querySelector('canvas[aria-label="Engine driven map renderer canvas"]');
        return c && c.width && c.height && c.getContext("2d").getImageData(0,0,c.width,c.height).data.some(x => x);
      });
    }
    const info = await page.evaluate(() => {
      const root = document.querySelector("#root");
      const images = Array.from(root.querySelectorAll("img"));
      const visible = images.filter(i => i.getBoundingClientRect().width && i.getBoundingClientRect().top < innerHeight);
      const broken = visible.filter(i => i.complete && !i.naturalWidth);
      const isExternal = i => /^https?:/.test(i.src) && !["localhost","127.0.0.1"].includes(new URL(i.src).hostname);
      const canvas = [...root.querySelectorAll("canvas")].map(c => {
        try {
          // Compare raw pixels so encoder metadata and compression cannot affect the digest.
          const ctx = c.getContext("2d");
          if (!ctx || !c.width || !c.height) return c.toDataURL();
          const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
          let hash = 2166136261;
          for (const byte of pixels) hash = Math.imul(hash ^ byte, 16777619);
          return c.width + "x" + c.height + ":" + hash;
        } catch { return "tainted"; }
      });
      return {
        title: document.title, route: root.getAttribute("data-client-route"),
        canonical: document.querySelector('link[rel="canonical"]')?.href,
        h1: root.querySelector("h1")?.textContent?.trim() ?? "", text: root.innerText.trim().length,
        styles: [...document.styleSheets].filter(s => s.href?.includes("/assets/")).length,
        images: images.length, visible: visible.length, broken: broken.filter(i => !isExternal(i)).length,
        blockedExternalImages: broken.filter(isExternal).map(i => new URL(i.src).hostname),
        canvas, overflow: document.documentElement.scrollWidth - innerWidth,
        remoteImages: images.filter(i => i.src.startsWith("http") && new URL(i.src).origin !== location.origin && i.src.includes("/static-v/")).length,
      };
    });
    if (info.canvas.includes("tainted")) failures.push("Unreadable canvas");
    if (info.broken) failures.push(info.broken + " visible broken images");
    if (!info.styles) failures.push("No application stylesheet");
    if (route === "/wario-dungeon" && !requests.some(r => !r.remote && r.p.includes("wairo-route-planner.worker-"))) failures.push("Planner worker missing");
    Object.assign(result, info);
    if (!info.text) failures.push("Missing page text");
    if (route === "/playthrough-guide" && !await page.getByText("Your first step", { exact: false }).count()) failures.push("Guide sections missing");
  } catch (e) { failures.push(e.message.slice(0, 240)); }
  finally { await context.close(); }
  result.remote = requests.filter(r => r.remote).length;
  result.primary = requests.length - result.remote;
  result.primaryPaths = [...new Set(requests.filter(r => !r.remote).map(r => r.p))].slice(0, 20);
  if (variant === "candidate" && !result.remote) failures.push("No requests to mirror");
  return result;
}

const fixture = await makeFixture({ exhaustive: full });
try {
  assert.deepEqual(fixture.manifest, await makeRelease(), "Repack assets after rebuilding");
  for (const bad of ["http://assets.pages.dev", "https://assets.pages.dev", "https://test.invalid", "https://1234abcd.site.pages.dev/path", "https://user@1234abcd.site.pages.dev"]) {
    assert.throws(() => checkedOrigin(bad));
  }
  await assert.rejects(verifyMirror(fixture.mirror, { ...fixture.manifest, version: 2 }, { local: true }), /mismatch/);
  fixture.logs.length = 0;
  checks.push({ verified: fixture.verified, documents: fixture.documents, fingerprint: fixture.manifest.fingerprint, invalidOriginsBlocked: true, staleReleaseBlocked: true });
  const search = (await readdir(path.join(root, "_search"), { recursive: true })).filter(f => f.endsWith(".html")).map(f => "_search/" + f);
  const metadata = html => html.match(/<(?:title|meta [^>]*(?:property="og:|name="(?:robots|description|twitter:))|link rel="canonical")[^>]*>(?:[^<]*<\/title>)?/g);
  for (const filename of ["index.html", "404.html", ...search]) {
    assert.deepEqual(metadata(await readFile(path.join(fixture.dir, filename), "utf8")), metadata(await readFile(path.join(root, filename), "utf8")), filename);
  }
  checks.push("Original search metadata preserved");
  await save("browsers");
  for (const engine of engineList) {
    const browser = await engines[engine].launch(launchOptions(engine));
    try {
      let next = 0;
      const compare = ["/", "/weekly-conquest", "/world-map-v2", "/world-builder", "/map-rewards", "/jobs", "/monsters", "/equipment-stats", "/wario-dungeon", "/eggs", "/item-sources"];
      await Promise.all(Array.from({ length: parallel }, async () => {
        while (next < selected.length) {
          const route = selected[next++];
          const candidate = await inspect(browser, engine, fixture, route, "candidate");
          if (compare.includes(route) || candidate.failures.length || candidate.overflow > 2) {
            const control = await inspect(browser, engine, fixture, route, "control");
            candidate.control = control;
            for (const k of ["h1", "canonical", "title"]) if (control[k] !== candidate[k]) candidate.failures.push("Different " + k);
            if (candidate.overflow > Math.max(2, control.overflow)) candidate.failures.push("Horizontal overflow regression");
            if (candidate.canvas?.length !== control.canvas?.length) candidate.failures.push("Canvas count changed");
          }
          if (candidate.failures.length) errors.push({ route, engine, failures: candidate.failures });
          results.push(candidate);
          if (results.length % 8 === 0 || results.length === total) {
            await save("browsers");
            console.log(results.length + "/" + total + "  failures " + errors.length);
          }
        }
      }));
      for (const [label, route, fault] of [
        ["outage", "/eggs", () => true],
        ["image outage", "/world-map-v2", p => p.startsWith("/static-v/")],
        ["dynamic chunk outage", "/jobs", p => /^\/assets\/jobs-[^/]+\.js$/.test(p)],
        ["stylesheet outage", "/monsters", p => p.endsWith(".css")],
      ]) {
        const start = fixture.logs.length;
        fixture.fail = fault;
        const result = await inspect(browser, engine, fixture, route, "candidate", true);
        fixture.fail = () => false;
        const injected = fixture.logs.slice(start).filter(r => r.kind === "mirror" && fault(r.name)).length;
        if (!injected) result.failures.push("Fault was never exercised");
        if (result.failures.length) errors.push({ label, engine, failures: result.failures });
        checks.push({ label, engine, injected, result });
      }
    } finally { await browser.close(); }
  }
  const leaks = fixture.logs.filter(l => l.kind === "mirror" && (l.cookie || l.method !== "GET" || !/^\/(?:static-v|assets)\//.test(l.name)));
  assert.ok(fixture.logs.some(l => l.kind === "candidate" && l.name === "/ka-api/auth/session" && l.cookie), "First-party session cookie missing");
  if (leaks.length) errors.push({ unexpectedMirrorRequests: leaks.slice(0, 4) });
  checks.push({ unexpectedMirrorRequests: leaks.length, requests: fixture.logs.length });
  if (errors.length) throw Error(JSON.stringify(errors.slice(0, 4)));
  await save("passed");
  console.log("Passed", file);
} catch (error) {
  await save("failed");
  throw error;
} finally { await fixture.close(); }
