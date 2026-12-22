import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { availableParallelism, freemem } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { dist } from "./release-assets.mjs";
import { launchOptions, makeFixture, mapReady, ready } from "./migration-local.mjs";
import { previousEntry } from "./previous-client.mjs";

// Count requests for a multi-tool visit, including back navigation, with a
// separate browser cache per device and mode. Never use these runs as timings.
const previous = process.env.KA_PREVIOUS_PUBLIC_DIR;
if (!previous || !path.isAbsolute(previous)) throw Error("Set KA_PREVIOUS_PUBLIC_DIR to the reviewed 5dbc3799 output");
const { fingerprint } = JSON.parse(await readFile(path.join(dist, "pages-assets", "ka-release.json")));
const output = path.join(dist, "player-sessions.json");
const devices = { mobile: {width:390,height:844}, desktop:{width:1440,height:900} };
const modes = ["previous","primary","media","full"];
const queue = Object.keys(devices).flatMap(device=>modes.map(mode=>({device,mode})));
const parallel = Math.max(1,Math.min(queue.length,Number(process.env.KA_SESSION_WORKERS || 4),
  Math.floor(availableParallelism()*.7), Math.floor((freemem()/2**30-4.5)/.85)));
assert.ok(Number.isInteger(parallel));
const report = { status:"running", fingerprint, total:queue.length, parallel,
  scope:"Anonymous Chrome with a fresh cache, then the same visit again in the same context. Local API fixtures with tracking disabled. Actual server requests exclude tracking. Model adds two events per page including Back. No timing claims.",
  checks:[], failures:[] };
const start = Date.now();
let writing = Promise.resolve();
async function save() {
  report.completed = report.checks.length+report.failures.length;
  report.percent = 100*report.completed/report.total;
  report.elapsedSeconds = (Date.now()-start)/1000;
  report.estimatedSecondsLeft = report.completed ? report.elapsedSeconds*(report.total-report.completed)/report.completed : null;
  const snapshot = JSON.stringify(report,null,2);
  writing = writing.then(()=>writeFile(output,snapshot));
  await writing;
}

async function trial(browser, {device,mode}) {
  const fixture = await makeFixture({mode:mode==="full" ? "full" : "media",verifiedFingerprint:fingerprint});
  const kind = mode==="previous" || mode==="primary" ? "control" : "candidate";
  if(mode==="previous") fixture.previousRoot = previous;
  let context;
  try {
    context = await browser.newContext({viewport:devices[device], isMobile:device==="mobile",
      hasTouch:device==="mobile", serviceWorkers:"block"});
    // Playwright routing disables the cache. Use Chrome's network block plus
    // the loopback-only host resolver from launchOptions instead.
    await context.addInitScript(()=>localStorage.setItem("kaApiBaseUrl",location.origin));
    const page = await context.newPage();
    page.setDefaultTimeout(15500);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setBlockedURLs",{urls:["https://*","wss://*"]});
    const errors = [];
    page.on("pageerror",error=>errors.push(error.message.slice(0,160)));
    page.on("response",response=>{
      if(!response.url().startsWith("http"))return;
      const url = new URL(response.url());
      if(response.status()>=400 || ![fixture[kind],fixture.mirror].includes(url.origin))errors.push(response.status()+" "+url.pathname);
    });
    async function visit(){
      const start = fixture.logs.length;
      const pages = [];
      const mounted = async route=>{
        try {
          await page.waitForFunction(path=>document.querySelector("#root")?.dataset.clientRoute===path,route);
          await page.waitForFunction(ready);
          if(route==="/world-map-v2")await page.waitForFunction(mapReady);
        } catch (error) {
          const current = await page.evaluate(()=>[location.pathname,document.querySelector("#root")?.dataset.clientRoute]);
          throw Error([route,JSON.stringify(current),pages.join(","),error.message].join(" "));
        }
        pages.push(route);
      };
      const open = async route=>{
        await page.locator('a[href="'+route+'"]:visible').first().click();
        await mounted(route);
      };
      const goBack = async route=>{
        await page.goBack();
        await mounted(route);
      };
      await page.goto(fixture[kind]+"/",{waitUntil:"domcontentloaded"});
      await mounted("/");
      await page.waitForLoadState("networkidle");
      await open("/jobs");
      await page.getByRole("searchbox",{name:"Search jobs",exact:true}).fill("Archer");
      await page.locator('a[href="/jobs/Archer"]:visible').first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("heading",{name:/Archer/}).waitFor();
      await dialog.getByRole("link",{name:/Open full job page/}).click();
      await mounted("/jobs/Archer");
      await page.waitForLoadState("networkidle");
      await goBack("/jobs");
      await goBack("/");
      for(const tool of ["/world-map-v2","/eggs","/monsters"]){
        await open(tool);
        await page.waitForLoadState("networkidle");
        await goBack("/");
      }
      await page.waitForLoadState("networkidle");
      assert.deepEqual(errors,[]);
      const logs = fixture.logs.slice(start);
      const primary = logs.filter(l=>l.kind===kind);
      const offloaded = logs.filter(l=>l.kind==="mirror");
      assert.equal(primary.length+offloaded.length,logs.length);
      assert.ok(primary.length>0);
      assert.ok(primary.every(l=>!l.name.endsWith("/analytics/events")));
      assert.ok(offloaded.every(l=>!l.cookie&&l.method==="GET"));
      if(kind==="control")assert.equal(offloaded.length,0);
      if(mode==="media")assert.ok(offloaded.every(l=>!/\.(?:css|js)$/.test(l.name)));
      const sum = entries=>entries.reduce((s,l)=>s+(l.bytes||0),0);
      return {pages, primary:primary.length, mirror:offloaded.length, primaryFileBytes:sum(primary),
        mirrorFileBytes:sum(offloaded), api:primary.filter(l=>/^\/(ka-api|api)\//.test(l.name)).length,
        plusTwoPerPage:primary.length+2*pages.length};
    }
    const cold = await visit();
    assert.equal(fixture.logs.some(l=>l.name==="/assets/"+previousEntry),mode==="previous");
    if(kind==="candidate")assert.ok(cold.mirror>0);
    const warm = await visit();
    assert.deepEqual(cold.pages,warm.pages);
    assert.ok(warm.primary+warm.mirror<cold.primary+cold.mirror);
    return {device,mode,cold,warm};
  } finally {await context?.close();await fixture.close();}
}
async function worker(browser) {
  for(let job;(job=queue.shift());){
    try{ report.checks.push(await trial(browser,job)); }
    catch(error){ report.failures.push({...job,message:error.message.slice(0,360),line:error.stack.split("\n").find(s=>s.includes("check-player-sessions"))?.trim().slice(-110)}); }
    await save();
    console.log(report.completed+"/"+report.total,job.device,job.mode,report.failures.length+" failed");
    if(report.failures.length>=2) break;
  }
}
await save();
const browser = await chromium.launch(launchOptions("chromium"));
try {
  report.browser=browser.version();
  await Promise.all(Array.from({length:parallel},()=>worker(browser)));
  assert.deepEqual(report.failures,[]);
  assert.equal(report.checks.length,report.total);
  assert.equal(new Set(report.checks.map(r=>JSON.stringify(r.cold.pages))).size,1);
  report.status="passed";
} catch(error){ report.status="failed"; throw error; }
finally {await browser.close();await save();}
