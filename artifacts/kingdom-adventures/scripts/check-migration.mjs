import assert from "node:assert/strict";
import { availableParallelism, freemem } from "node:os";
import { readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { engines, phoneContext, reportPrefix } from "./migration-browsers.mjs";
import pngjs from "pngjs";
import { dist, checkedOrigin, verifyMirror, makeRelease } from "./release-assets.mjs";
import { root, makeFixture, isolate, launchOptions, ready, mapReady, routes } from "./migration-local.mjs";
import { checkToolArt } from "./check-tool-art.mjs";

const testRoutes = process.argv.slice(2);
const full = testRoutes.length === 0;
const mode = process.env.KA_CHECK_RELEASE || "full";
const screens = new Set(["/jobs", "/monsters", "/equipment-stats", "/eggs", "/map-rewards", "/item-sources"]);
assert.ok(["media", "full"].includes(mode));
const selected = full ? routes : testRoutes;
const cores = availableParallelism();
const requested = Number(process.env.KA_ROUTE_WORKERS || (engines.webkit ? 4 : 8));
assert.ok(Number.isInteger(requested) && requested > 0 && requested <= 16);
const parallel = Math.max(1, Math.min(requested, Math.floor(cores * 0.6), Math.floor((freemem() / (2 ** 30) - 4.5) / (engines.webkit ? 1.15 : 0.8))));
const checks = [];
const results = [];
const errors = [];
const started = Date.now();
const file = path.join(dist, reportPrefix + "migration-" + (mode === "media" ? "media-" : "") + (full ? "check" : "subset") + ".json");
const engineList = Object.keys(engines);
const total = selected.length * engineList.length;
let writes = Promise.resolve();
async function save(status) {
  const elapsed = (Date.now() - started) / 1000;
  const snapshot = JSON.stringify({ status, mode, parallel, total, completed: results.length,
    percent: Math.round(results.length / total * 1000) / 10,
    elapsed, pagesPerSecond: results.length / elapsed,
    etaSeconds: results.length ? (total - results.length) * elapsed / results.length : null,
    checks, errors, results }, null, 2);
  writes = writes.then(() => writeFile(file, snapshot));
  await writes;
}

async function inspect(browser, engine, fixture, route, variant, expectFailure = false) {
  const context = await browser.newContext({ ...phoneContext(browser), serviceWorkers: "block" });
  await isolate(context, fixture);
  // Use two distinct sites, as with vercel.app and pages.dev.
  await context.addCookies([{ name: "ka_session", value: "local-only", url: fixture[variant], httpOnly: true }]);
  const page = await context.newPage();
  if (screens.has(route)) await page.clock.setFixedTime(new Date("2026-12-22T10:00:00Z"));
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
    if (screens.has(route) && !expectFailure) {
      const screen = await page.screenshot({ animations: "disabled", caret: "hide" });
      Object.defineProperty(result, "screenshot", { value: screen });
    }
    if (route === "/icon-library") {
      const gallery = page.frameLocator('iframe[title="Icon name library"]');
      const search = gallery.locator("#searchInput");
      await search.waitFor();
      const count = await gallery.locator(".icon-card img[loading=lazy]").count();
      if (count < 800) failures.push("Missing lazy gallery assets");
      const initialImages = requests.filter(r => r.p.includes("/website_icons/")).length;
      if (initialImages >= count / 2) failures.push("Gallery loaded most of its icons immediately");
      await search.fill("Kairo King Statue");
      await search.press("End");
      const statue = gallery.locator('img[alt="Kairo King Statue"]');
      await statue.scrollIntoViewIfNeeded();
      // Scrolling promotes a lazy image. WebKit cancels decode requests made
      // before it finishes selecting the source.
      await page.waitForFunction(() => {
        const doc = document.querySelector('iframe[title="Icon name library"]')?.contentDocument;
        const img = doc?.querySelector('img[alt="Kairo King Statue"]');
        return img?.complete && img.naturalWidth > 0;
      });
      await statue.evaluate(i => i.decode());
      if (await gallery.locator('.icon-card[data-category]:not(.hidden)').count() !== 1) failures.push("Gallery filter failed");
      result.gallery = { count, initialImages, searchedLastIcon: true };
    }
    if (route === "/wario-dungeon") {
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await page.getByText("Leftover after route:", { exact: false }).first().waitFor();
      result.plannerCalculated = true;
    }
    if (["/world-map-v2", "/world-builder", "/weekly-conquest"].includes(route)) {
      await page.waitForFunction(mapReady);
      const bundles = requests.filter(r => r.p.includes("/static-v/map-sprites/"));
      // Weekly Conquest also displays two images in the bridge legend.
      // The legend is independent of the canvas and may render before the map.
      const separate = requests.filter(r => /\/world-assets\/(chip|building|nature|wall|game_2)\/[^/]+\.png$/.test(r.p)
        && !(route === "/weekly-conquest" && /\/chip\/(mizu00|logbridge00)\.png$/.test(r.p)));
      if (!expectFailure && (bundles.length !== 1 || separate.length > 0)) failures.push("Expected only the map sprite bundle");
    } else if (["/", "/eggs", "/jobs", "/monsters", "/equipment-stats"].includes(route)
      && requests.some(r => r.p.includes("/static-v/map-sprites/"))) {
      failures.push("Map sprites downloaded on an unrelated route");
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
    if (await page.locator("[data-route-error]").count()) failures.push("Tool failed after startup");
    if (route === "/playthrough-guide" && !await page.getByText("Your first step", { exact: false }).count()) failures.push("Guide sections missing");
  } catch (e) { failures.push(e.message.slice(0, 240)); }
  finally { await context.close(); }
  result.remote = requests.filter(r => r.remote).length;
  result.primary = requests.length - result.remote;
  result.primaryPaths = [...new Set(requests.filter(r => !r.remote).map(r => r.p))].slice(0, 20);
  // This standalone page has no header or artwork. Some browsers also
  // skip the favicon. Never allow versioned media to silently stay local.
  const noArtwork = mode === "media" && route === "/event-reminders" && result.images === 0 &&
    !requests.some(r => r.p.startsWith("/static-v/") || /^\/assets\/.*\.txt$/.test(r.p));
  if (variant === "candidate" && !result.remote && !noArtwork) failures.push("No requests to mirror");
  return result;
}

const fixture = await makeFixture({ exhaustive: full, mode });
try {
  assert.deepEqual(fixture.manifest, await makeRelease(), "Repack assets after rebuilding");
  if (full && mode === "full") checks.push(await checkToolArt(root));
  for (const bad of ["http://assets.pages.dev", "https://assets.pages.dev", "https://test.invalid", "https://1234abcd.site.pages.dev/path", "https://user@1234abcd.site.pages.dev"]) {
    assert.throws(() => checkedOrigin(bad));
  }
  await assert.rejects(verifyMirror(fixture.mirror, { ...fixture.manifest, version: 2 }, { local: true }), /mismatch/);
  fixture.intercept = (name, res) => {
    if (name.endsWith(".js")) res.removeHeader("Access-Control-Allow-Origin");
    return false;
  };
  await assert.rejects(verifyMirror(fixture.mirror, fixture.manifest, { local: true }), /CORS/);
  fixture.intercept = undefined;
  fixture.logs.length = 0;
  checks.push({ verified: fixture.verified, documents: fixture.documents, fingerprint: fixture.manifest.fingerprint, invalidOriginsBlocked: true, staleReleaseBlocked: true });
  const search = (await readdir(path.join(root, "_search"), { recursive: true })).filter(f => f.endsWith(".html")).map(f => "_search/" + f);
  const metadata = html => html.match(/<title\b[^>]*>[^<]*<\/title>|<meta\b(?![^>]*name="ka-asset-origin")[^>]*>|<link\b[^>]*rel="canonical"[^>]*>|<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi);
  for (const filename of ["index.html", "404.html", ...search]) {
    assert.deepEqual(metadata(await readFile(path.join(fixture.dir, filename), "utf8")), metadata(await readFile(path.join(root, filename), "utf8")), filename);
  }
  checks.push("Original search metadata preserved");
  await save("browsers");
  for (const engine of engineList) {
    const browser = await engines[engine].launch(launchOptions(engine));
    try {
      let next = 0;
      const compare = ["/", "/weekly-conquest", "/world-map-v2", "/world-builder", "/map-rewards", "/jobs", "/monsters", "/equipment-stats", "/wario-dungeon", "/eggs", "/item-sources", "/icon-library"];
      await Promise.all(Array.from({ length: parallel }, async () => {
        while (next < selected.length) {
          const route = selected[next++];
          const candidate = await inspect(browser, engine, fixture, route, "candidate");
          if (compare.includes(route) || candidate.failures.length || candidate.overflow > 2) {
            const control = await inspect(browser, engine, fixture, route, "control");
            candidate.control = control;
            if (control.failures.length) candidate.failures.push(...control.failures.map(f => "Control: " + f));
            if (candidate.screenshot && control.screenshot) {
              const a = pngjs.PNG.sync.read(candidate.screenshot);
              const b = pngjs.PNG.sync.read(control.screenshot);
              let changed = 0;
              for (let n = 0; n < a.data.length; n += 4) {
                if (Math.max(...[0,1,2].map(c => Math.abs(a.data[n+c] - b.data[n+c]))) > 8) changed++;
              }
              candidate.pixelComparison = { changed, total: a.width * a.height };
              if (changed > a.width * a.height * .001 || a.width !== b.width || a.height !== b.height) {
                candidate.failures.push("Visible differences");
                const label = path.join(dist, "compare-" + mode + "-" + engine + route.replaceAll("/", "-"));
                await writeFile(label + "-candidate.png", candidate.screenshot);
                await writeFile(label + "-control.png", control.screenshot);
              }
            }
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
        ["stylesheet outage", "/", p => p.endsWith(".css")],
      ]) {
        if (mode === "media" && (label.includes("chunk") || label.includes("stylesheet"))) continue;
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
  const leaks = fixture.logs.filter(l => l.kind === "mirror" &&
    (l.cookie || l.method !== "GET" || !/^\/(?:static-v|assets)\//.test(l.name) || (mode === "media" && /\.(js|css)$/.test(l.name))));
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
