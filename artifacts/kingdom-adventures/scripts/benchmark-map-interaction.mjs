import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { dist } from "./release-assets.mjs";
import { makeFixture, launchOptions, mapReady, ready } from "./migration-local.mjs";

const label = process.env.KA_BENCH_LABEL || "map";
assert.match(label,/^[a-z0-9-]+$/);
const output = path.join(dist,label+"-touch.json");
const started = Date.now();
const viewport = { width:390, height:844 };
const fixture = await makeFixture({mode:"media"});
const browser = await chromium.launch(launchOptions("chromium"));
const samples = [];
const report = { status:"running",browser:browser.version(),viewport,cpu:6,
  fingerprint:fixture.manifest.fingerprint,total:12,samples,frames:{} };
async function save() {
  report.completed = samples.length;
  report.percent = Math.round(samples.length*100/report.total);
  report.elapsedSeconds = (Date.now()-started)/1000;
  report.movesPerSecond = samples.length/Math.max(.001,report.elapsedSeconds);
  report.estimatedMoveSecondsLeft = samples.length ? (report.total-samples.length)/report.movesPerSecond : null;
  await writeFile(output,JSON.stringify(report,null,2));
}
try {
  const page = await browser.newPage({viewport,isMobile:true,hasTouch:true,serviceWorkers:"block"});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message.slice(0,200)));
  const cdp = await page.context().newCDPSession(page);
  // Two animation frames alone can complete before React has redrawn the map.
  // Wait for this foreground canvas to redraw and the next frame opportunity.
  await page.addInitScript(() => {
    window.mapRedraws = 0;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function(...args) {
      if (this.canvas.getAttribute("aria-label") === "Engine driven map renderer canvas") window.mapRedraws++;
      return clear.apply(this,args);
    };
  });
  await cdp.send("Network.enable");
  await cdp.send("Network.setBlockedURLs",{urls:["https://*","wss://*"]});
  await cdp.send("Emulation.setCPUThrottlingRate",{rate:report.cpu});
  await save();
  await page.goto(fixture.candidate+"/world-map-v2",{waitUntil:"domcontentloaded"});
  await page.waitForFunction(ready);
  await page.waitForFunction(mapReady);
  await page.waitForLoadState("networkidle");
  const canvas = page.locator('canvas[aria-label="Engine driven map renderer canvas"]');
  const paint = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
  const hash = () => canvas.evaluate(async c => {
    const bytes = c.getContext("2d").getImageData(0,0,c.width,c.height).data;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
    return Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
  });
  const point = await canvas.evaluate(c => {
    c.scrollIntoView({block:"center"});
    const b=c.getBoundingClientRect();
    const x=Math.floor(b.left+b.width/2);
    const y=Math.floor((Math.max(80,b.top)+Math.min(b.bottom,innerHeight-30))/2);
    return {x,y,hit:document.elementFromPoint(x,y)===c};
  });
  assert.equal(point.hit,true);
  await paint();
  report.frames.start = await hash();
  const touch = (type,points) => cdp.send("Input.dispatchTouchEvent",{type,touchPoints:points.map(([dx,dy],id) =>
    ({id,x:point.x+dx,y:point.y+dy}))});
  await touch("touchStart",[[0,0]]);
  await paint();
  for(let n=1;n<=report.total;n++){
    const {before,draws} = await page.evaluate(()=>({before:performance.now(),draws:window.mapRedraws}));
    await touch("touchMove",[[n*8,-n*5]]);
    const after = await page.evaluate(({draws,before}) => new Promise((resolve,reject) => {
      function next(now) {
        if (window.mapRedraws>draws) return resolve(performance.now());
        if (now-before>5000) return reject(new Error("Touch did not redraw terrain within 5 seconds"));
        requestAnimationFrame(next);
      }
      requestAnimationFrame(next);
    }),{draws,before});
    samples.push(Math.round(after-before));
    if(n===6) { report.frames.middle=await hash();await save(); }
  }
  await touch("touchEnd",[]);
  await paint();
  report.frames.end = await hash();
  assert.equal(new Set(Object.values(report.frames)).size,3);
  await touch("touchStart",[[-45,0],[45,0]]);
  await touch("touchMove",[[-75,0],[75,0]]);
  await paint();
  await touch("touchEnd",[]);
  await paint();
  report.frames.pinch = await hash();
  assert.notEqual(report.frames.pinch,report.frames.end);
  await page.getByRole("button",{name:"Show levels",exact:true}).click();
  await paint();
  report.frames.levels = await hash();
  assert.notEqual(report.frames.levels,report.frames.pinch);
  await page.getByRole("button",{name:"Hide levels",exact:true}).click();
  await paint();
  assert.equal(await hash(),report.frames.pinch);
  assert.deepEqual(errors,[]);
  const sorted = [...samples].sort((a,b)=>a-b);
  report.medianMs = (sorted[5]+sorted[6])/2;
  report.maxMs = sorted.at(-1);
  report.over200ms = samples.filter(ms=>ms>200).length;
  report.status="passed";
  console.log("Touch moves",samples,"median",report.medianMs,"max",report.maxMs);
} catch(error) {
  report.status="failed";
  report.error=error.message.slice(0,240);
  throw error;
} finally {
  await save();
  await browser.close();
  await fixture.close();
}
