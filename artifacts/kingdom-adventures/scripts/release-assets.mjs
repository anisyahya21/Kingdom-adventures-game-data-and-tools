import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fetchPrevious, packPrevious, stagePrevious } from "./previous-client.mjs";

export const dist = path.resolve(import.meta.dirname, "../dist");
const publicRoot = path.join(dist, "public");
const pages = path.join(dist, "pages-assets");
const concurrency = Math.min(24, Math.max(2, Math.floor(availableParallelism() * 0.8)));
const digest = data => createHash("sha256").update(data).digest("base64");
export const headers = {
  "Access-Control-Allow-Origin": "*",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Timing-Allow-Origin": "*",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};
export const immutable = "public, max-age=31536000, immutable";
const headerFile = [
  "/*", ...Object.entries(headers).map(([k, v]) => "  " + k + ": " + v),
  "/assets/*", "  Cache-Control: " + immutable,
  "/static-v/*", "  Cache-Control: " + immutable,
  "/ka-release.json", "  Cache-Control: no-store", "",
].join("\n");

async function each(items, fn) {
  let index = 0;
  let failure;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (!failure && index < items.length) {
      try { await fn(items[index++]); } catch (error) { failure = error; }
    }
  }));
  if (failure) throw failure;
}

async function listFiles(dir) {
  const entries = await readdir(path.join(publicRoot, dir), { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile()).map(entry =>
    path.relative(publicRoot, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
}

// Mirror only immutable output. In particular no HTML routes, personal data,
// API handlers, service workers, maps of JS sources or unversioned guide dumps.
export async function makeRelease(copy = false) {
  const names = [...await listFiles("assets"), ...await listFiles("static-v")].filter(name =>
    name.startsWith("assets/")
      ? !/\.worker-[\w-]+\.js$/.test(name) && /\.(js|css|txt|png|svg|webp|woff2?)$/.test(name)
      : /\.(png|jpg|webp|svg|inf|opt|seb|bin|txt)$/.test(name) || name.endsWith("/character-rules.json")
  ).sort();
  // Reserve space for the manifest, _headers, 404.html and old-client archive.
  if (!names.length || names.length + 4 > 20000) throw Error("Unexpected Pages file count " + names.length);
  if (copy) {
    await rm(pages, { recursive: true, force: true });
    const dirs = [...new Set(names.map(name => path.dirname(name)))];
    await each(dirs, dir => mkdir(path.join(pages, dir), { recursive: true }));
  }
  const records = new Map();
  await each(names, async name => {
    const bytes = await readFile(path.join(publicRoot, name));
    if (bytes.length > 25 * 1024 * 1024) throw Error("File exceeds Pages limit: " + name);
    if (name.endsWith(".js") && /syncedDevices|syncGroupId|loadoutBoxSetupShares/.test(bytes.toString())) {
      throw Error("Workspace data in public output: " + name);
    }
    records.set("/" + name, { sha256: digest(bytes), bytes: bytes.length });
    if (copy) await writeFile(path.join(pages, name), bytes);
  });
  const files = Object.fromEntries(names.map(name => ["/" + name, records.get("/" + name)]));
  const manifest = { version: 1, fingerprint: digest(JSON.stringify(files)), files };
  if (copy) {
    // A real 404 prevents Pages from returning a successful SPA page for a missing chunk.
    await Promise.all([
      writeFile(path.join(pages, "_headers"), headerFile),
      writeFile(path.join(pages, "404.html"), "<!doctype html><title>Asset not found</title>"),
      writeFile(path.join(pages, "ka-release.json"), JSON.stringify(manifest)),
    ]);
  }
  return manifest;
}

export function checkedOrigin(value, local = false) {
  const url = new URL(value);
  if (url.origin !== value || !(
    /^https:\/\/[a-f0-9]{8}\.[a-z0-9-]+\.pages\.dev$/.test(value) ||
    (local && /^http:\/\/127\.0\.0\.1:\d+$/.test(value))
  )) throw Error("Use a pinned Cloudflare Pages deployment origin without a trailing slash");
  return value;
}

export async function verifyMirror(origin, manifest, { local = false, exhaustive = false } = {}) {
  checkedOrigin(origin, local);
  const get = pathname => fetch(origin + pathname, {
    redirect: "error", credentials: "omit", signal: AbortSignal.timeout(15000),
  });
  const response = await get("/ka-release.json");
  if (!response.ok || digest(await response.text()) !== digest(JSON.stringify(manifest))) {
    throw Error("Release manifest mismatch. Keep the website on its current origin.");
  }
  const paths = Object.keys(manifest.files);
  const samples = exhaustive ? paths : [
    ...paths.filter(p => p.endsWith(".js") || p.endsWith(".css")),
    ...[".png", ".txt", ".json", ".webp", ".bin"].map(ext => paths.find(p => p.endsWith(ext))),
  ].filter(Boolean);
  await each(samples, async pathname => {
    const response = await get(pathname);
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || response.headers.get("access-control-allow-origin") !== "*" ||
      !response.headers.get("cache-control")?.includes("immutable") ||
      (pathname.endsWith(".js") && !/javascript/.test(type)) ||
      (pathname.endsWith(".css") && !type.includes("text/css")) || type.includes("text/html") ||
      digest(new Uint8Array(await response.arrayBuffer())) !== manifest.files[pathname].sha256) {
      throw Error("Mirror failed byte, MIME, CORS or cache check for " + pathname);
    }
  });
  const missing = await get("/assets/missing-ka-release-check.js");
  if (missing.status !== 404) throw Error("Mirror must serve a real 404");
  return samples.length;
}

// Inlined before the document's first resource. HTML always stays on the
// existing domain. A bad release cannot strand players behind a blank page.
function installFallback(origin, full) {
  const retryKey = "ka-local-assets:" + origin;
  const marker = document.querySelector('meta[name="ka-asset-origin"]');
  try {
    if (full && sessionStorage.getItem(retryKey)) marker.remove();
  } catch {
    // A disabled session store cannot remember the single permitted retry.
    // Pick the first-party module graph from the start in that case.
    if (full) marker.remove();
  }
  window.addEventListener("error", event => {
    const el = event.target;
    if (el instanceof HTMLLinkElement && el.rel === "stylesheet" && el.href.startsWith(origin + "/assets/")) {
      el.href = el.href.slice(origin.length);
    } else if (el instanceof HTMLImageElement && el.src.startsWith(origin + "/static-v/")) {
      event.stopImmediatePropagation();
      el.src = el.src.slice(origin.length);
    } else if (el instanceof SVGImageElement && el.href.baseVal.startsWith(origin + "/static-v/")) {
      el.setAttribute("href", el.href.baseVal.slice(origin.length));
    }
  }, true);
  // An unresponsive server may never fire an error. When eager images are
  // still stuck, retry the same URLs on the app origin. Lazy images retain
  // native lazy loading. Never duplicate a completed image.
  document.addEventListener("DOMContentLoaded", () => {
    setTimeout(() => {
      const pending = Array.from(document.images).filter(image =>
        !image.complete && image.src.startsWith(origin + "/static-v/"));
      if (!pending.some(image => {
        if (image.loading !== "lazy") return true;
        const rect = image.getBoundingClientRect();
        return rect.width && rect.bottom > 0 && rect.top < innerHeight;
      })) return;
      marker.dataset.localMedia = "1";
      for (const image of pending) image.src = image.src.slice(origin.length);
    }, 10000);
  }, { once: true });
  if (!full) return;
  // A black-holed connection need not emit a script or CSS error. Recover
  // once when the app has not mounted. Never use a timer on an active page.
  function retryLocal() {
    if (!marker.isConnected) return false;
    try {
      if (sessionStorage.getItem(retryKey)) return false;
      sessionStorage.setItem(retryKey, "1");
      location.reload();
      return true;
    } catch { return false; }
  }
  if (!marker.isConnected) return;
  const firstUrl = location.href;
  const mounted = () => document.querySelector("#root[data-client-route]") && !document.querySelector("[data-route-loading]");
  const noResponse = setTimeout(() => {
    // When no module has arrived at all, avoid waiting the full allowance
    // intended for slow parsing, rendering and route-specific imports.
    const anyModule = performance.getEntriesByType("resource").some(r =>
      r.name.startsWith(origin + "/assets/") && r.responseEnd > 0);
    if (!anyModule && !mounted() && firstUrl === location.href) retryLocal();
  }, 6000);
  // Only watch the initial mount. A slow later navigation must not cause
  // a reload while the player is editing a form.
  const observer = new MutationObserver(() => {
    if (mounted() || location.href !== firstUrl) {
      observer.disconnect();
      clearTimeout(noResponse);
      clearTimeout(watchdog);
    }
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, attributeFilter: ["data-client-route"] });
  const watchdog = setTimeout(() => {
    observer.disconnect();
    if (!mounted() && firstUrl === location.href) retryLocal();
  }, 15000);
  setTimeout(() => {
    for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
      if (!link.sheet && link.href.startsWith(origin + "/assets/")) link.href = link.href.slice(origin.length);
    }
  }, 6000);
  window.addEventListener("vite:preloadError", event => {
    // A missing optional dialog must not reload the tool under it.
    if (document.getElementById("root")?.dataset.clientRoute === location.pathname) return;
    const message = String(event.payload?.message);
    if (/dynamically imported|importing a module|module script|preload CSS/i.test(message) && retryLocal()) event.preventDefault();
  });
}

// A static cross-origin modulepreload is fetched even after the marker
// has been removed. On WebKit those hung requests can also block the
// local retry. Select the same host for preloads and the entry module.
function preloadModules(modules) {
  const origin = document.querySelector('meta[name="ka-asset-origin"]')?.content ?? "";
  for (const [path, integrity] of modules) {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.crossOrigin = "anonymous";
    link.integrity = integrity;
    link.href = origin + path;
    document.head.appendChild(link);
  }
}

function startModule(path, integrity) {
  const marker = document.querySelector('meta[name="ka-asset-origin"]');
  const script = document.createElement("script");
  script.type = "module";
  script.crossOrigin = "anonymous";
  script.integrity = integrity;
  script.src = (marker?.content ?? "") + path;
  if (marker) script.onerror = () => {
    marker.remove();
    startModule(path, integrity);
  };
  document.head.appendChild(script);
}

export function rewriteDocument(html, origin, manifest, gallery = false, mode = "media") {
  if (mode !== "media" && mode !== "full") throw Error("KA_ASSET_MODE must be media or full");
  const full = !gallery && mode === "full";
  const files = manifest.files;
  if (html.includes('name="ka-asset-origin"')) throw Error("Expected original HTML");
  const init = '<meta name="ka-asset-origin" content="' + origin + '">' +
    '<script>(' + installFallback.toString() + ')(' + JSON.stringify(origin) + ',' + full + ')</script>';
  let document = html.replace(/<meta charset="UTF-8"\s*\/?>/i, match => match + init);
  if (full) {
    const entry = html.match(/<script type="module" crossorigin src="(\/assets\/[\w-]+\.js)"><\/script>/);
    if (!entry || !files[entry[1]]) throw Error("Expected an original Vite entry");
    const sri = "sha256-" + files[entry[1]].sha256;
    const modules = [[entry[1], sri]];
    document = document
      .replace(/<link rel="modulepreload" crossorigin href="(\/assets\/[\w-]+\.js)"\s*\/?>/g, (_, src) => {
        modules.push([src, "sha256-" + files[src].sha256]);
        return "";
      })
      // Firefox can keep modules blocked on the original stylesheet even
      // after changing its href. Keep the render-blocking CSS first-party.
      .replace(/<link ([^>]*?)href="(\/assets\/[^"]+\.css)"/g, (_, attrs, src) =>
        '<link ' + attrs + 'integrity="sha256-' + files[src].sha256 + '" href="' + src + '"')
      .replace(entry[0],
        '<script>(' + preloadModules.toString() + ')(' + JSON.stringify(modules) + ')</script>' +
        '<script type="module">(' + startModule.toString() + ')(' +
        JSON.stringify(entry[1]) + ',' + JSON.stringify(sri) + ')</script>');
  }
  return document.replace(/<(img|image|link)\b([^>]*?)\b(src|href)="(\/static-v\/[^"]+)"/g,
      (match, tag, attrs, field, src) => {
        if (!files[decodeURIComponent(src.split("?")[0])]) return match;
        return "<" + tag + attrs + 'crossorigin="anonymous" ' + field + '="' + origin + src + '"';
      });
}

// When output is separate only the HTML overlays are written. A local server
// serves all other files from dist/public without a second copy of the site.
export async function prepareDocuments(origin, manifest, output = publicRoot, mode = "media") {
  const names = ["index.html", "404.html", "icon-library-preview.html", ...(await listFiles("_search")).filter(f => f.endsWith(".html"))];
  await each(names, async name => {
    const html = await readFile(path.join(publicRoot, name), "utf8");
    const result = rewriteDocument(html, origin, manifest, name === "icon-library-preview.html", mode);
    if (!result.includes('name="ka-asset-origin"')) throw Error("Missing mirror marker in " + name);
    const target = path.join(output, name);
    if (output !== publicRoot) await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, result);
  });
  return names.length;
}

// The reviewed website and the matching static release travel together in
// Git. A later unreviewed build can still run entirely from its own origin.
// Explicit KA_ASSET_ORIGIN/KA_ASSET_MODE settings retain their strict checks.
const kaMedia = {
  origin: "https://9b0ef57c.ka-community-assets.pages.dev",
  fingerprint: "lMCTIYhs5V5ib0hR/rwuDSfutCcFiJXm4PS8M+rb4Yo=",
};

export function pinnedMedia(env, fingerprint) {
  const preview = env.VERCEL_ENV === "preview" && env.VERCEL_GIT_COMMIT_REF === "ka-media-ready-20261222";
  const production = env.VERCEL_ENV === "production" && env.VERCEL_GIT_COMMIT_REF === "main";
  if ((!preview && !production) || env.KA_ASSET_ORIGIN !== undefined || env.KA_ASSET_MODE !== undefined) return null;
  if (fingerprint === kaMedia.fingerprint) return kaMedia.origin;
  if (preview || env.VERCEL_GIT_COMMIT_MESSAGE?.includes("[ka-media-20261222]")) {
    throw Error("The reviewed media release does not match this build");
  }
  console.warn("New asset fingerprint. Deploying first-party files until a matching media release is verified.");
  return null;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const preserve = process.env.KA_KEEP_PREVIOUS_CLIENT === "1";
  if (process.argv[2] !== "activate" && (await readFile(path.join(publicRoot,"index.html"),"utf8")).includes('name="ka-asset-origin"')) {
    throw Error("Use the original same-origin build for packing and verification");
  }
  if (process.argv[2] === "pack") {
    const previous = process.env.KA_PREVIOUS_PUBLIC_DIR;
    if (preserve && !previous) throw Error("Set KA_PREVIOUS_PUBLIC_DIR to the reviewed previous build");
    const manifest = await makeRelease(true);
    const handoff = preserve ? await packPrevious(previous,pages) : null;
    const rows = Object.values(manifest.files);
    console.log(JSON.stringify({ pages, files: rows.length + 3 + Number(preserve), bytes: rows.reduce((n, r) => n + r.bytes, 0),
      largest: Math.max(handoff?.packageBytes || 0,...rows.map(r => r.bytes)), fingerprint: manifest.fingerprint, handoff }));
  } else if (process.argv[2] === "verify") {
    const origin = checkedOrigin(process.env.KA_ASSET_ORIGIN);
    const manifest = await makeRelease();
    const verified = await verifyMirror(origin, manifest, { exhaustive: process.argv.includes("--all") });
    const previous = preserve ? (await fetchPrevious(origin)).size : 0;
    console.log(JSON.stringify({ origin, verified, fingerprint: manifest.fingerprint, previous }));
  } else if (process.argv[2] === "activate") {
    const built = process.env.VERCEL_ENV ? await makeRelease() : undefined;
    const pin = built && pinnedMedia(process.env, built.fingerprint);
    const target = pin || process.env.KA_ASSET_ORIGIN;
    if (preserve && !target) throw Error("Previous client requested without a pinned release");
    if (target) {
      const origin = checkedOrigin(target);
      const mode = process.env.KA_ASSET_MODE || "media";
      if (mode !== "media" && mode !== "full") throw Error("KA_ASSET_MODE must be media or full");
      const manifest = built ?? await makeRelease();
      const verified = await verifyMirror(origin, manifest);
      const previous = preserve || pin ? await stagePrevious(await fetchPrevious(origin), publicRoot) : null;
      const documents = await prepareDocuments(origin, manifest, publicRoot, mode);
      console.log(JSON.stringify({ origin, mode, verified, documents, fingerprint: manifest.fingerprint, previous }));
    } else console.log("Using same-origin assets");
  } else throw Error("Expected pack, verify or activate");
}
