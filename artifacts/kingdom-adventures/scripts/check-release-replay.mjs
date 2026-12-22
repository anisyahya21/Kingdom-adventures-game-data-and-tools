import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { engines, phoneContext, reportPrefix } from "./migration-browsers.mjs";
import pngjs from "pngjs";
import { dist } from "./release-assets.mjs";
import { isolate, launchOptions, makeFixture, ready } from "./migration-local.mjs";

// Exercise the current /combat/replay route with the saved regression record.
// No remote simulation, writes to player accounts or messages are needed.
const project = process.env.KA_TEST_WORKSPACE || path.resolve(dist, "../../../..");
const data = path.join(project,"RE-evidence/20260920-battle-regression-pass/fixtures/generated-battle-regression.json");
const { record } = JSON.parse(await readFile(data, "utf8"));
assert.ok(record?.replay?.units?.length > 1);
const started = Date.now();
const file = path.join(dist, reportPrefix + "migration-replay.json");
const report = { status:"running", total:2*Object.keys(engines).length, checks:[], failures:[] };
async function save() {
  report.elapsedSeconds = (Date.now() - started)/1000;
  report.completed = report.checks.length + report.failures.length;
  report.percent = report.completed * 100 / report.total;
  report.estimatedSecondsLeft = report.completed ? report.elapsedSeconds * (report.total-report.completed)/report.completed : null;
  await writeFile(file, JSON.stringify(report,null,2));
}
async function inspect(browser, fixture) {
  const offset = fixture.logs.length;
  const context = await browser.newContext({ ...phoneContext(browser),serviceWorkers:"block" });
  await isolate(context,fixture);
  const page = await context.newPage();
  const errors = [];
  const pending = new Set();
  const assets = new Set();
  page.on("request", r => {
    if (r.url().startsWith("http://")) pending.add(r);
  });
  page.on("requestfinished", r => {
    if (pending.delete(r)) assets.add(new URL(r.url()).pathname);
  });
  page.on("requestfailed", r => pending.delete(r));
  page.on("pageerror", e => errors.push(e.message.slice(0,160)));
  page.on("response", r => {
    if (r.status()>=400 && r.url().startsWith("http://")) errors.push(r.status()+" "+new URL(r.url()).pathname);
  });
  page.setDefaultTimeout(22000);
  try {
    await page.addInitScript(saved => {
      if (location.pathname === "/combat/replay") sessionStorage.setItem("ka-generated-battle-1", saved);
    },JSON.stringify(record));
    await page.goto(fixture.candidate+"/combat/replay",{waitUntil:"domcontentloaded"});
    await page.waitForFunction(ready);
    const root = page.locator('[data-generated-replay="loaded"]');
    await root.waitFor();
    const settled = async () => {
      try {
        await page.waitForLoadState("networkidle");
        await page.waitForFunction(count => {
          const scene = document.querySelector(".ka-frame__stage");
          return scene?.querySelectorAll("[data-unit-root]").length === count &&
            [...scene.querySelectorAll("img")].every(i => i.complete && i.naturalWidth > 0);
        }, record.replay.units.length);
      } catch (error) {
        const state = await root.evaluate(el => ({
          units:el.querySelectorAll("[data-unit-root]").length,
          tick:el.dataset.generatedTick,playing:el.dataset.generatedPlaying,
          images:[...el.querySelectorAll("img")].filter(i => !i.complete || !i.naturalWidth).length
        })).catch(()=>({ missing:true }));
        console.error("Replay did not settle",JSON.stringify({
          state,assets:assets.size,pending:[...pending].slice(0,8).map(r=>new URL(r.url()).pathname),errors
        }));
        throw error;
      }
    };
    const action = name => root.locator('[data-action="'+name+'"]');
    const tick = async () => Number(await root.getAttribute("data-generated-tick"));
    await action("restart").click();
    await settled();
    const initial = await tick();
    const max = Number(await root.getAttribute("data-generated-max-tick"));
    assert.equal(initial,Number(await root.getAttribute("data-generated-min-tick")));
    assert.equal(await root.getAttribute("data-generated-playing"),"0");
    assert.ok(max>50);
    const actors = root.locator("[data-unit-root]");
    const count = await actors.count();
    assert.equal(count, record.replay.units.length);
    const state = () => actors.evaluateAll(items => items.map(el => [
      el.dataset.generatedUnitId,el.dataset.generatedCell,el.dataset.generatedVisual,el.style.left,el.style.top,
    ]).sort((a,b) => String(a[0]).localeCompare(String(b[0]))));
    const beginning = await state();
    const snapshot = async () => pngjs.PNG.sync.read(await root.locator(".ka-frame__stage").screenshot({
      animations:"disabled", caret:"hide",
    }));
    const first = await snapshot();
    await action("step-forward").click();
    assert.equal(await tick(),initial+1);
    await action("step-back").click();
    assert.equal(await tick(),initial);
    await action("toggle-play").click();
    await page.waitForFunction(n => Number(document.querySelector("[data-generated-tick]")?.dataset.generatedTick)>=n,initial+12);
    await action("toggle-play").click();
    assert.equal(await root.getAttribute("data-generated-playing"),"0");
    const advanced = await tick();
    const seek = action("timeline");
    await seek.press("Home");
    assert.equal(await tick(),initial);
    await seek.press("PageUp");
    assert.ok(await tick()>initial);
    await settled();
    const moved = JSON.stringify(await state()) !== JSON.stringify(beginning);
    assert.ok(moved);
    assert.equal(await actors.locator('img').evaluateAll(nodes => nodes.filter(i => i.complete && !i.naturalWidth).length),0);
    const later = await snapshot();
    assert.deepEqual([later.width,later.height],[first.width,first.height]);
    let changed = 0;
    for (let i=0;i<first.data.length;i+=4) {
      if ([0,1,2].some(channel => Math.abs(first.data[i+channel]-later.data[i+channel])>8)) changed++;
    }
    assert.ok(changed>500,"Battle stage pixels did not change");
    const backgrounds = await root.locator(".simBelt,.ka-hud-item").evaluateAll(nodes =>
      nodes.map(n => getComputedStyle(n).backgroundImage.startsWith('url("data:image/png')));
    assert.ok(backgrounds.length>=2 && backgrounds.every(Boolean),"Missing embedded control art");
    await seek.press("End");
    await page.waitForFunction(n => Number(document.querySelector("[data-generated-tick]")?.dataset.generatedTick)===n,max);
    assert.equal(await root.getAttribute("data-generated-playing"),"0");
    assert.deepEqual(errors,[]);
    const remote = fixture.logs.slice(offset).filter(l => l.kind==="mirror");
    assert.ok(remote.length>0 && remote.every(l => l.method==="GET" && !l.cookie));
    return { count, initial, advanced, max, moved, changed, controls:backgrounds.length, mirrorRequests:remote.length, completedPaths:assets.size };
  } finally {
    try { await page.close(); } finally { await context.close(); }
  }
}

await save();
for (const mode of ["media","full"]) {
  const fixture = await makeFixture({mode});
  report.fingerprint ??= fixture.manifest.fingerprint;
  assert.equal(report.fingerprint,fixture.manifest.fingerprint);
  try {
    for (const [engine,type] of Object.entries(engines)) {
      const browser = await type.launch(launchOptions(engine));
      try {
        report.checks.push({mode,engine,...await inspect(browser,fixture)});
      } catch(error) {
        report.failures.push({mode,engine,message:error.message.slice(0,300),line:error.stack.split("\n").find(x=>x.includes("at inspect"))});
      } finally { await browser.close(); }
      await save();
      console.log(report.completed+"/"+report.total,mode,engine,report.failures.length+" failures");
    }
  } finally { await fixture.close(); }
}
report.status = report.failures.length?"failed":"passed";
await save();
if (report.failures.length) {
  console.error(JSON.stringify(report.failures));
  process.exitCode = 1;
}
