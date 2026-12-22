import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { dist, headers, immutable, prepareDocuments, verifyMirror } from "./release-assets.mjs";

const app = path.join(dist, "..");
const config = JSON.parse(await readFile(path.join(app, "vercel.json")));
const retained = config.rewrites.filter(r=>r.source.startsWith("/static-v/") && r.source.endsWith("/:rest*"));
const types = {
  ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".txt": "text/plain", ".json": "application/json",
  ".html": "text/html", ".wasm": "application/wasm", ".xml": "application/xml", ".woff2": "font/woff2",
  ".mp4": "video/mp4", ".gif": "image/gif", ".mp3": "audio/mpeg",
};
const rules = config.rewrites.filter(r => r.destination.startsWith("/_search") && !r.source.includes(":"));
export const routes = ["/", ...rules.map(r => r.source)];
const destinations = new Map(rules.map(r => [decodeURIComponent(r.source), r.destination]));
const documentPath = (name) => name === "/" ? "/index.html" : destinations.get(name) ?? name;
export const root = path.join(dist, "public");
const assets = path.join(dist, "pages-assets");
export const ready = () => document.querySelector("#root")?.hasAttribute("data-client-route")
  && !document.querySelector("[data-route-loading], [data-route-error]") && document.querySelector("#root")?.innerText.length > 10;

// Before the terrain arrives the renderer already fills the canvas with
// opaque water. A nonzero alpha or a single painted pixel is insufficient.
export function mapReady() {
  const c = document.querySelector('canvas[aria-label="Engine driven map renderer canvas"]');
  if (!c?.width || !c.height || !c.parentElement.querySelector(':scope > img[aria-hidden="true"]')) return false;
  const pixels = new Uint32Array(c.getContext("2d").getImageData(0,0,c.width,c.height).data.buffer);
  const colors = new Set();
  for (let i=0; i<pixels.length; i+=37) {
    colors.add(pixels[i]);
    if (colors.size > 100) return true;
  }
  return false;
}

export async function makeFixture({ exhaustive = false, api, mode = "full", verifiedFingerprint } = {}) {
  const local = { local: true, exhaustive };
  const manifest = JSON.parse(await readFile(path.join(assets, "ka-release.json")));
  const cache = new Map();
  const logs = [];
  const servers = [];
  const state = { fail: () => false, manifest, logs, mode, api };
  const dir = await mkdtemp(path.join(dist, "migration-preview-"));
  const close = async () => {
    for (const server of servers) { server.closeAllConnections(); server.close(); }
    if (path.dirname(dir) !== dist || !path.basename(dir).startsWith("migration-preview-")) throw Error("Unexpected preview path");
    await rm(dir, { recursive: true, force: true, maxRetries: 2 });
  };
  async function listen(kind) {
    const server = createServer(async (req, res) => {
      try {
        const name = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
        const remote = kind === "mirror";
        const entry = { kind, name, method: req.method, cookie: !!req.headers.cookie };
        logs.push(entry);
        const override = state.initialFiles?.get(kind + name);
        if (override) {
          if (remote) res.setHeader("Access-Control-Allow-Origin","*");
          res.writeHead(200, {"Content-Type":override.type,"Cache-Control":"no-store"});
          return res.end(override.body);
        }
        if (state.missing?.(name)) {
          if (remote) res.setHeader("Access-Control-Allow-Origin","*");
          res.writeHead(404, { "Content-Type":"text/plain", "Cache-Control":"no-store" });
          return res.end("Earlier file unavailable");
        }
        if (remote) {
          for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
          if (state.intercept?.(name, res)) return;
          if (state.fail(name, res)) {
            res.statusCode = 503;
            return res.end();
          }
        } else if (name.startsWith("/_vercel/")) {
          res.setHeader("Content-Type", "text/javascript");
          return res.end("");
        } else if (/^\/(?:ka-api|api)\//.test(name)) {
          if (state.api && await state.api(req, res, name)) return;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          if (name.endsWith("/event-reminders/subscriptions/sync-client-context") && req.method === "POST") {
            for await (const _chunk of req) { /* Read the submitted body like Express. */ }
            return res.end('{"ok":true,"updated":0}');
          }
          if (req.method !== "GET") { res.statusCode = 405; return res.end("{}"); }
          if (name.endsWith("/event-reminders/discord/status")) return res.end('{"connected":false,"username":"","oauthConfigured":false,"lastError":"","missingErrors":[],"config":{}}');
          if (name.endsWith("/event-reminders/telegram/status")) return res.end('{"configured":false,"botUsername":"","botUrl":"","idHelperUrl":""}');
          if (name.endsWith("/guides/jaza-gitbook")) {
            res.setHeader("Content-Type", "text/plain");
            return res.end(await readFile(path.join(app, "src/lib/jaza-gitbook.md")));
          }
          if (name === "/ka-api/auth/session") return res.end('{"authenticated":false,"guest":true}');
          if (name.endsWith("/guides")) return res.end('{"guides":[]}');
          if (name.endsWith("/shared")) return res.end('{"loadouts":[],"loadoutBoxSetups":[]}');
          return res.end("{}");
        }
        let target = remote ? name : documentPath(name);
        let base = remote ? assets : root;
        if (!remote && (target === "/index.html" || target.startsWith("/_search/") || target === "/404.html" || target === "/icon-library-preview.html")) {
          if (kind === "candidate") base = dir;
        }
        if (!remote && state.previousRoot) {
          base = state.previousRoot;
          if (target.startsWith("/_search/")) target = "/index.html";
        } else if (!remote && state.previousAssets) {
          if (state.previousAssets.has(name)) base = dir;
          for (const rule of retained) {
            const prefix = rule.source.slice(0,-6);
            if (name.startsWith(prefix)) target = rule.destination.slice(0,-6)+name.slice(prefix.length);
          }
        }
        const file = path.resolve(base, "." + target);
        if (!file.startsWith(base + path.sep)) { res.statusCode = 403; return res.end(); }
        const ext = path.extname(file);
        const gzip = /\b(?:gzip)\b/.test(req.headers["accept-encoding"] ?? "") && /\.(html|js|css|svg|txt|json)$/.test(target);
        const key = file + (gzip ? ".gz" : "");
        let data = cache.get(key);
        if (!data) {
          if (!(await stat(file).catch(() => null))?.isFile()) {
            res.statusCode = 404;
            return res.end("missing");
          }
          data = await readFile(file);
          if (gzip) data = gzipSync(data, { level: 3 });
          cache.set(key, data);
        }
        res.setHeader("Content-Type", types[ext] ?? "application/octet-stream");
        res.setHeader("Cache-Control", /^\/(static-v|assets)\//.test(name) ? immutable : "no-store");
        // Browsers probe a video's header and tail separately. Serve real
        // byte ranges instead of a fresh full download for every probe.
        if (ext === ".mp4") {
          res.setHeader("Accept-Ranges","bytes");
          const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
          if (range) {
            const start = Number(range[1]);
            const end = range[2] ? Math.min(Number(range[2]),data.length-1) : data.length-1;
            if (start>end) {
              res.writeHead(416,{"Content-Range":"bytes */"+data.length});
              return res.end();
            }
            res.statusCode = 206;
            res.setHeader("Content-Range","bytes "+start+"-"+end+"/"+data.length);
            data = data.subarray(start,end+1);
          }
          res.setHeader("Content-Length",data.length);
        }
        if (gzip) res.setHeader("Content-Encoding", "gzip");
        entry.bytes = data.length;
        res.end(data);
      } catch (error) {
        res.statusCode = 500;
        res.end(String(error));
      }
    });
    servers.push(server);
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    return "http://" + (kind === "mirror" ? "127.0.0.1" : "localhost") + ":" + server.address().port;
  }
  try {
    state.mirror = await listen("mirror");
    state.verified = verifiedFingerprint === manifest.fingerprint ? 0 : await verifyMirror(state.mirror, manifest, local);
    state.documents = await prepareDocuments(state.mirror, manifest, dir, mode);
    state.candidate = await listen("candidate");
    state.control = await listen("control");
    state.dir = dir;
    state.close = close;
    logs.length = 0;
    return state;
  } catch (error) { await close(); throw error; }
}

export async function isolate(context, fixture) {
  // Permit exactly the local servers. Real requests, no rewrites or DOM patches.
  const allowed = [fixture.candidate, fixture.control, fixture.mirror];
  await context.route("**/*", route => {
    const { origin } = new URL(route.request().url());
    return allowed.includes(origin) ? route.continue() : route.abort();
  });
}

export function launchOptions(engine) {
  return engine === "chromium" ? {
    channel: "chrome", headless: true,
    args: ["--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"],
  } : { headless: true };
}
