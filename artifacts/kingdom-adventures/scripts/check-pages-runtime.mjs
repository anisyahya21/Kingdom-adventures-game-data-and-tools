import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { dist, headers, immutable, makeRelease } from "./release-assets.mjs";
import { previousFiles, previousPackage } from "./previous-client.mjs";

// Exercise Wrangler's own Pages asset handler and _headers parser in-process.
// No listener, login, proxy, deployment or provider requests.
process.env.WRANGLER_SEND_METRICS = "false";
const edge = createRequire(path.resolve(process.env.KA_EDGE_TOOLS ||
  path.join(dist, "../.tmp/migration/edge-tools"), "package.json"));
const { unstable_generateASSETSBinding: assets } = edge("wrangler");
const { Request } = edge("miniflare");
const directory = path.join(dist, "pages-assets");
const output = path.join(dist, "pages-runtime-check.json");
const manifest = await makeRelease();
const files = Object.entries(manifest.files);
const parallel = Math.min(20, Math.max(1, Math.floor(availableParallelism()*.8)));
const report = { status:"running", fingerprint:manifest.fingerprint, total:files.length,
  completed:0, parallel, bytes:0, contentTypes:{}, failures:[] };
const start = Date.now();
let writes = Promise.resolve();
async function save() {
  report.percent = Math.round(report.completed*1000/report.total)/10;
  report.elapsedSeconds = (Date.now()-start)/1000;
  report.filesPerSecond = report.completed/Math.max(.001,report.elapsedSeconds);
  report.estimatedSecondsLeft = report.completed ? (report.total-report.completed)/report.filesPerSecond : null;
  const snapshot = JSON.stringify(report,null,2);
  writes = writes.then(()=>writeFile(output,snapshot));
  await writes;
}

const controller = new AbortController();
const local = await assets({ directory, log:console, signal:controller.signal });
const get = name => local(new Request("http://127.0.0.1"+name,{ headers:{ origin:"http://localhost:3000" } }));
let next=0;
async function verifyFile() {
  while (next<files.length && !report.failures.length) {
    const [name,info] = files[next++];
    try {
      const response = await get(name);
      assert.equal(response.status,200);
      for (const [k,v] of Object.entries(headers)) assert.equal(response.headers.get(k),v,k);
      assert.equal(response.headers.get("cache-control"),immutable);
      assert.equal(response.headers.has("set-cookie"),false);
      const type = response.headers.get("content-type")?.split(";")[0];
      assert.ok(type && type!=="text/html");
      if (name.endsWith(".js")) assert.match(type,/javascript/);
      if (name.endsWith(".css")) assert.equal(type,"text/css");
      if (name.endsWith(".json")) assert.equal(type,"application/json");
      if (/\.(png|webp|svg|jpg)$/.test(name)) assert.ok(type.startsWith("image/"));
      const data = new Uint8Array(await response.arrayBuffer());
      assert.equal(data.length,info.bytes);
      assert.equal(createHash("sha256").update(data).digest("base64"),info.sha256);
      report.contentTypes[type] = (report.contentTypes[type]||0)+1;
      report.bytes+=data.length;
      report.completed++;
      if (report.completed%500===0) {
        console.log(report.completed+"/"+report.total);
        await save();
      }
    } catch (error) {
      report.failures.push({name,error:error.message.slice(0,200)});
    }
  }
}

try {
  await save();
  const response = await get("/ka-release.json");
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(await response.text(),JSON.stringify(manifest));
  assert.equal(await readFile(path.join(directory,"ka-release.json"),"utf8"),JSON.stringify(manifest));
  const handoff = await get("/" + previousPackage);
  if (handoff.status === 200) {
    assert.equal(handoff.headers.get("set-cookie"),null);
    assert.equal(handoff.headers.get("access-control-allow-origin"),"*");
    const data = Buffer.from(await handoff.arrayBuffer());
    assert.deepEqual(data,await readFile(path.join(directory,previousPackage)));
    report.retainedModules = previousFiles(data).size;
  } else {
    assert.equal(handoff.status,404);
    assert.notEqual(process.env.KA_KEEP_PREVIOUS_CLIENT,"1","Missing previous client");
  }
  for (const name of ["/assets/missing-test.js","/_headers","/ka-api/auth/session","/event-reminder-sw.js"]) {
    assert.equal((await get(name)).status,404,name);
  }
  report.missingIs404=true;
  await Promise.all(Array.from({length:parallel},verifyFile));
  assert.deepEqual(report.failures,[]);
  assert.equal(report.completed,report.total);
  report.status="passed";
  console.log("Verified",report.completed,"files with the Pages handler and original upload rules.");
} catch(error) {
  report.status="failed";
  report.error=error.message.slice(0,380);
  throw error;
} finally {
  controller.abort();
  await save();
}
