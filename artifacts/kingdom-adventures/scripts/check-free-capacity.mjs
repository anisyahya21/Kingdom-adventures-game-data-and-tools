import assert from "node:assert/strict";
import { availableParallelism, freemem } from "node:os";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { dist } from "./release-assets.mjs";
import { makeFixture, launchOptions, mapReady, ready, routes } from "./migration-local.mjs";

// Relative weights from the existing 30-page baseline. These are scenario
// inputs, not visitor counts or an assertion about the current traffic mix.
const weights = [
  ["/marriage/compatibility",884],
  ["/eggs",1000],
  ["/",2500],
  ["/gacha-events",434],
  ["/jobs-marriage",622],
  ["/weekly-conquest",475],
  ["/equipment-stats",547],
  ["/jobs",731],
  ["/marriage/simulator",491],
  ["/monsters",422],
  ["/houses",396],
  ["/skills",280],
  ["/shops",487],
  ["/research",255],
  ["/timed-events",353],
  ["/wario-dungeon",239],
  ["/guides",337],
  ["/marriage/match-finder",279],
  ["/map-rewards",237],
  ["/shops/skill-shop",195],
  ["/world-map-v2",196],
  ["/item-sources",203],
  ["/survey",197],
  ["/training-facilities",166],
  ["/facilities",136],
  ["/combat/multi-box",71],
  ["/shops/weapon-shop",128],
  ["/shops/item-shop",108],
  ["/shops/armor-shop",126],
  ["/combat/multi-box/match-stats",7],
];
const screens = {
  mobile: { width:390, height:844, weight:.65 },
  desktop: { width:1440, height:900, weight:.35 },
};
const modes = ["primary","media","full"];
const plans = { cdn:1_000_000, transfer:100e9, render:5e9, analyticsEvents:50_000 };
const jobs = modes.flatMap(mode => weights.flatMap(([route,weight]) =>
  Object.keys(screens).map(device => ({mode,route,device,weight}))));
assert.ok(jobs.every(j => routes.includes(j.route)));
const output = path.join(dist, "free-capacity.json");
const manifest = JSON.parse(await readFile(path.join(dist,"pages-assets","ka-release.json")));
const parallel = Math.max(1, Math.min(Number(process.env.KA_CAPACITY_WORKERS || 8),
  Math.floor(availableParallelism()*.7), Math.floor((freemem()/2**30-4.5)/.85)));
assert.ok(Number.isInteger(parallel) && parallel<=16);
const conditions = {
  screens, plans, reservedFraction:.2, coldFractions:[.05,.173,.35,1],
  assumedResponseBytes:[1000,5000,20000], analyticsResponseBytes:600, headerBytes:500,
  extraRequests:["KA page view","Vercel Analytics event"],
  scope:"Anonymous Chrome, first viewport then a fresh navigation to the same URL with the same cache. No scrolling, accounts, service workers or third parties. Vercel analytics script stubbed. All servers local.",
  boundary:"CDN request and transfer planning estimates only. No requests per second, uptime or concurrency guarantee. API response sizes, device and page weights, cache mix and reserve are assumptions. Other projects, crawlers, interactions and deployment churn consume more.",
};
const started=Date.now();
const report = { status:"running", fingerprint:manifest.fingerprint, conditions, parallel, total:jobs.length, records:[], failures:[] };
const key=({mode,route,device})=>[mode,route,device].join("|");
if(process.env.KA_CAPACITY_RESUME==="1"){
  const old=JSON.parse(await readFile(output));
  assert.equal(old.fingerprint,report.fingerprint);
  assert.deepEqual(old.conditions,conditions);
  const completed = new Map(old.records.map(r=>[key(r),r]));
  report.records=jobs.flatMap(j=>completed.get(key(j))?.weight===j.weight?[completed.get(key(j))]:[]);
}
const done = new Set(report.records.map(key));
const remaining = jobs.filter(j=>!done.has(key(j)));
const reused = done.size;
let writes=Promise.resolve();
async function save() {
  report.completed=report.records.length+report.failures.length;
  report.percent=Math.round(1000*report.completed/report.total)/10;
  report.elapsedSeconds=(Date.now()-started)/1000;
  report.pairsPerSecond=(report.completed-reused)/Math.max(report.elapsedSeconds,.001);
  report.estimatedSecondsLeft=report.pairsPerSecond?(report.total-report.completed)/report.pairsPerSecond:null;
  report.reused=reused;
  const snapshot=JSON.stringify(report,null,2);
  writes=writes.then(()=>writeFile(output,snapshot));
  await writes;
}

async function pair(browser, site, job) {
  const {width,height}=screens[job.device];
  const context=await browser.newContext({viewport:{width,height}, isMobile:job.device==="mobile",
    hasTouch:job.device==="mobile",serviceWorkers:"block"});
  try {
    const page=await context.newPage();
    const cdp=await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setBlockedURLs",{urls:["https://*","wss://*"]});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message.slice(0,160)));
    page.on("response",response=>{
      if(response.status()>=400 && response.url().startsWith("http://"))errors.push(response.status()+" "+new URL(response.url()).pathname);
    });
    const kind = job.mode==="primary" ? "control" : "candidate";
    async function navigate() {
      const start=site.logs.length;
      await page.goto(site[kind]+job.route,{waitUntil:"domcontentloaded"});
      await page.waitForFunction(ready);
      if(["/world-map-v2","/weekly-conquest"].includes(job.route)) await page.waitForFunction(mapReady);
      await page.waitForLoadState("networkidle");
      const logs=site.logs.slice(start);
      const primary=logs.filter(l=>l.kind===kind);
      const mirror=logs.filter(l=>l.kind==="mirror");
      assert.equal(primary.length+mirror.length,logs.length);
      assert.equal(primary.filter(l=>l.name===job.route).length,1);
      assert.ok(mirror.every(l=>!l.cookie&&l.method==="GET"));
      if(kind==="control")assert.equal(mirror.length,0);
      if(job.mode==="media")assert.ok(mirror.every(l=>!l.name.match(/\.(css|js)$/)));
      assert.ok(primary.every(l=>!l.name.endsWith("/analytics/events")));
      assert.deepEqual(errors,[]);
      const sum=entries=>entries.reduce((s,l)=>s+(l.bytes||0),0);
      return {requests:primary.length, bytes:sum(primary), api:primary.filter(l=>/^\/(ka-api|api)\//.test(l.name)).length,
        remote:mirror.length, remoteBytes:sum(mirror), versioned:logs.filter(l=>/^\/(assets|static-v)\//.test(l.name)).length};
    }
    const cold=await navigate();
    const warm=await navigate();
    assert.ok(cold.versioned>0 && warm.versioned<cold.versioned,"No static cache reuse");
    return {...job,cold,warm};
  } finally {await context.close();}
}

// Collect request counts in parallel. Never interpret these runs as timings.
async function worker(browser) {
  let site;
  try {
    for(let job;(job=remaining.shift());) {
      const mode=job.mode==="full"?"full":"media";
      if(site?.mode!==mode) {
        await site?.close();
        site=await makeFixture({mode,verifiedFingerprint:manifest.fingerprint});
      }
      try{report.records.push(await pair(browser,site,job));}
      catch(e){report.failures.push({...job,message:e.message.slice(0,320)});}
      await save();
      if(report.completed%10===0||report.failures.length) console.log(report.completed+"/"+report.total,report.percent+"%",report.failures.length+" failed",Math.round(report.elapsedSeconds)+"s elapsed, ETA "+Math.round(report.estimatedSecondsLeft)+"s");
      if(report.failures.length>=5)break;
    }
  }finally{await site?.close();}
}

function scenario(mode,cold,apiBytes) {
  let total=0,requests=0,transfer=0,render=0,offloaded=0;
  for(const record of report.records.filter(r=>r.mode===mode)){
    const factor=record.weight*screens[record.device].weight;
    for(const [sample,share] of [[record.cold,cold],[record.warm,1-cold]]){
      const w=factor*share;
      total+=w;
      const n=sample.requests+conditions.extraRequests.length;
      const payload=sample.api*apiBytes+conditions.analyticsResponseBytes;
      requests+=w*n;
      transfer+=w*(sample.bytes+payload+n*conditions.headerBytes+conditions.analyticsResponseBytes);
      render+=w*payload;
      offloaded+=w*sample.remote;
    }
  }
  const limits={cdn:Math.floor(plans.cdn*total/requests),transfer:Math.floor(plans.transfer*total/transfer),render:Math.floor(plans.render*total/render)};
  return {mode,cold,apiBytes,primaryPerView:+(requests/total).toFixed(2),remotePerView:+(offloaded/total).toFixed(2),
    primaryBytes:Math.round(transfer/total), renderBytes:Math.round(render/total), limits,
    withReserve:Math.floor((1-conditions.reservedFraction)*Math.min(...Object.values(limits)))};
}

await save();
const browser=await chromium.launch(launchOptions("chromium"));
report.browser=browser.version();
try {
  const results=await Promise.allSettled(Array.from({length:parallel},()=>worker(browser)));
  for(const result of results) if(result.status==="rejected") throw result.reason;
  assert.equal(report.failures.length,0,JSON.stringify(report.failures.slice(0,2)));
  assert.equal(report.records.length,jobs.length);
  assert.equal(new Set(report.records.map(key)).size,jobs.length);
  report.scenarios=conditions.coldFractions.flatMap(cold=>modes.flatMap(mode=>conditions.assumedResponseBytes.map(bytes=>scenario(mode,cold,bytes))));
  report.status="passed";
  console.table(report.scenarios.filter(s=>s.apiBytes===5000).map(({mode,cold,primaryPerView,withReserve})=>({mode,cold,primaryPerView,withReserve})));
} catch(e) {report.status="failed";throw e;}
finally {await save();await browser.close();}
