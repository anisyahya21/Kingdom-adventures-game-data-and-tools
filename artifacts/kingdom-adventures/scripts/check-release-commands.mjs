// Run the actual release CLI on a copy. Substitute only the remote transport.
// A fresh temporary directory prevents touching the original site's HTML.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { dist, pinnedMedia } from "./release-assets.mjs";
import { makeFixture } from "./migration-local.mjs";
import { previousEntry, previousPackage } from "./previous-client.mjs";

const run = promisify(execFile);
const manifest = JSON.parse(await readFile(path.join(dist,"pages-assets/ka-release.json"),"utf8"));
const previous = process.env.KA_PREVIOUS_PUBLIC_DIR;
if (!previous || !path.isAbsolute(previous)) throw Error("Set KA_PREVIOUS_PUBLIC_DIR to the reviewed previous build");
const report = {status:"running",fingerprint:manifest.fingerprint,checks:[],total:9};
const output = path.join(dist,"release-commands.json");
const started = Date.now();
async function save(check) {
  if (check) report.checks.push(check);
  report.completed = report.checks.length;
  report.percent = 100*report.completed/report.total;
  report.elapsedSeconds = (Date.now()-started)/1000;
  report.estimatedSecondsLeft = report.completed ? (report.total-report.completed)*report.elapsedSeconds/report.completed : null;
  await writeFile(output,JSON.stringify(report,null,2));
  if(check)console.log(report.completed+"/"+report.total,check);
}
const origin = "https://00000000.ka-offline-check.pages.dev";
const fixture = await makeFixture({mode:"media",verifiedFingerprint:manifest.fingerprint});
const temp = await mkdtemp(path.join(dist, "check-cli-"));
const original = path.join(dist,"public");
const copy = path.join(temp,"dist/public");
const scripts = path.join(temp,"scripts");
const guarded = path.join(scripts,"local-transport.mjs");
const cli = path.join(scripts,"release-assets.mjs");
async function invoke(args,extra={},expected=null) {
  const env = {...process.env, KA_KEEP_PREVIOUS_CLIENT:"1",KA_ASSET_MODE:"media",KA_ASSET_ORIGIN:origin,...extra};
  try {
    const {stdout} = await run(process.execPath,["--import","./scripts/local-transport.mjs",cli,...args],{
      env,cwd:temp,windowsHide:true,timeout:60000,
    });
    if(expected)throw Error("CLI accepted an invalid release");
    return JSON.parse(stdout.trim().split("\n").at(-1));
  } catch(error) {
    if(!expected)throw error;
    assert.equal(error.code,1);
    assert.match(error.stderr,expected);
    assert.deepEqual(await readFile(path.join(copy,"index.html")),await readFile(path.join(original,"index.html")));
    assert.deepEqual((await readdir(path.join(copy,"assets"))).sort(),(await readdir(path.join(original,"assets"))).sort());
  }
}
try {
  await save();
  const preview = {VERCEL_ENV:"preview",VERCEL_GIT_COMMIT_REF:"ka-media-ready-20261222"};
  const production = {VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"main"};
  const pin = pinnedMedia(preview,manifest.fingerprint);
  assert.match(pin,/^https:\/\/[a-f0-9]{8}\.ka-community-assets\.pages\.dev$/);
  assert.equal(pinnedMedia(production,manifest.fingerprint),pin);
  assert.equal(pinnedMedia({},manifest.fingerprint),null);
  assert.equal(pinnedMedia({...preview,VERCEL_GIT_COMMIT_REF:"unrelated"},manifest.fingerprint),null);
  assert.equal(pinnedMedia({...production,KA_ASSET_ORIGIN:""},manifest.fingerprint),null);
  assert.throws(()=>pinnedMedia(preview,"invalid"),/does not match/);
  assert.throws(()=>pinnedMedia({...production,VERCEL_GIT_COMMIT_MESSAGE:"[ka-media-20261222]"},"invalid"),/does not match/);
  assert.equal(pinnedMedia(production,"later-build"),null);
  await save("Preview and production share the reviewed pin and reject a mismatched release");
  await mkdir(scripts,{recursive:true});
  await mkdir(copy,{recursive:true});
  await Promise.all(["assets","static-v","index.html","404.html","icon-library-preview.html","_search"].map(file=>
    cp(path.join(original,file),path.join(copy,file),{recursive:true})));
  await Promise.all(["release-assets.mjs","previous-client.mjs"].map(name=>
    cp(path.join(import.meta.dirname,name),path.join(scripts,name))));
  assert.match(fixture.mirror,/^http:\/\/127\.0\.0\.1:\d+$/);
  await writeFile(guarded,[
    'import assert from "node:assert/strict";',
    'const localFetch = globalThis.fetch;',
    'globalThis.fetch = (input, options) => {',
    '  const url = new URL(input);',
    '  assert.equal(url.origin,'+JSON.stringify(origin)+');',
    '  assert.equal(options.credentials,"omit");',
    '  assert.equal(options.redirect,"error");',
    '  return localFetch('+JSON.stringify(fixture.mirror)+'+url.pathname,options);',
    '};',
  ].join("\n"));
  const pack = await invoke(["pack"],{KA_ASSET_ORIGIN:""});
  assert.equal(pack.fingerprint,manifest.fingerprint);
  const local = path.join(temp,"dist/pages-assets");
  for (const name of [previousPackage,"ka-release.json","_headers","404.html"]) {
    assert.deepEqual(await readFile(path.join(local,name)),await readFile(path.join(dist,"pages-assets",name)));
  }
  await save("Repacked the identical manifest, headers and old-client archive");
  await invoke(["activate"],{KA_ASSET_ORIGIN:""},/without a pinned release/);
  await save("Missing pin rejected before changing the site");
  await invoke(["activate"],{KA_ASSET_ORIGIN:"https://ka-offline-check.pages.dev"},/pinned Cloudflare/);
  await save("Floating alias rejected before changing the site");
  fixture.intercept = (name,res)=>{
    if(name!=="/ka-release.json") return false;
    res.end("{}");
    return true;
  };
  await invoke(["activate"],{},/manifest mismatch/);
  await save("Wrong release rejected before changing the site");
  fixture.intercept = (name,res)=>{
    if(name!=="/"+previousPackage) return false;
    res.writeHead(404);
    res.end();
    return true;
  };
  await invoke(["activate"],{},/Missing previous client/);
  await save("Missing continuity archive rejected before changing the site");
  fixture.intercept = undefined;
  const verify = await invoke(["verify","--all"]);
  assert.equal(verify.fingerprint,manifest.fingerprint);
  assert.equal(verify.verified,Object.keys(manifest.files).length);
  assert.equal(verify.previous,pack.handoff.files);
  report.verified = verify.verified;
  await save("Full offline verification accepted the release");
  const activated = await invoke(["activate"]);
  assert.equal(activated.fingerprint,manifest.fingerprint);
  assert.equal(activated.mode,"media");
  assert.equal(activated.documents,fixture.documents);
  assert.equal(activated.previous.available,verify.previous);
  assert.ok(activated.previous.added>0);
  assert.ok(!(await readdir(path.join(copy,"assets"))).includes(previousEntry));
  const html = await readFile(path.join(copy,"index.html"),"utf8");
  assert.ok(html.includes('name="ka-asset-origin" content="'+origin+'"'));
  assert.ok(html.includes('<script type="module" crossorigin src="/assets/'));
  assert.ok(!html.includes(origin+"/assets/"));
  assert.ok(html.includes(origin+"/static-v/"));
  const files=(await readdir(path.join(copy,"_search"),{recursive:true})).filter(s=>s.endsWith(".html"));
  files.push(...["index.html","404.html","icon-library-preview.html"].map(name=>path.join("..",name)));
  assert.equal(files.length,activated.documents);
  for (const file of files) {
    const candidate = await readFile(path.join(copy,"_search",file),"utf8");
    const expected = await readFile(path.join(fixture.dir,"_search",file),"utf8");
    assert.ok(candidate===expected.replaceAll(fixture.mirror,origin),file);
  }
  report.documents = activated.documents;
  report.previous = activated.previous;
  await save("CLI activation matches the exact media templates under browser test");
  assert.ok(fixture.logs.every(l=>l.kind==="mirror" && !l.cookie && l.method==="GET"));
  assert.ok(!(await readFile(path.join(original,"index.html"),"utf8")).includes('name="ka-asset-origin"'));
  await save("Only anonymous loopback reads and no changes to the input build");
  assert.equal(report.completed,report.total);
  report.status="passed";
} catch(error) {
  report.status="failed";
  report.error=error.message.slice(0,320);
  throw error;
} finally {
  await fixture.close();
  if (path.dirname(temp)!==dist || !path.basename(temp).startsWith("check-cli-")) throw Error("Unexpected staging path");
  await rm(temp,{recursive:true,force:true,maxRetries:2});
  await save();
}
