import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { engines, phoneContext, reportPrefix } from "./migration-browsers.mjs";
import { dist } from "./release-assets.mjs";
import { makeFixture, isolate, launchOptions, ready, root } from "./migration-local.mjs";

const scenarios = ["version-change", "one-miss", "persistent-miss", "preview", "working-preview"];
const output = path.join(dist, reportPrefix + "stale-tabs.json");
const start = Date.now();
const report = { status:"running",checks:[],failures:[],total:3*scenarios.length*Object.keys(engines).length };
let writes=Promise.resolve();
async function save() {
  report.completed = report.checks.length+report.failures.length;
  report.percent = Math.round(report.completed*1000/report.total)/10;
  report.elapsedSeconds = (Date.now()-start)/1000;
  report.estimatedSecondsLeft = report.completed ? (report.total-report.completed)*report.elapsedSeconds/report.completed : null;
  const snapshot=JSON.stringify(report,null,2);
  writes=writes.then(()=>writeFile(output,snapshot));
  await writes;
}

// Synthesize the preceding release only for the already-open home tab.
// The Jobs import in its module table points to a retired file. The
// subsequent document gets the unmodified, current build including SRI.
async function earlierHome(fixture,mode) {
  const raw = await readFile(path.join(mode==="primary" ? root : fixture.dir,"index.html"),"utf8");
  const current = await readFile(path.join(root,"index.html"),"utf8");
  const entry = current.match(/<script type="module" crossorigin src="(\/assets\/[\w-]+\.js)"/)[1];
  const code = await readFile(path.join(root,entry),"utf8");
  const chunk = code.match(/import\("\.\/(jobs-[\w-]{8}\.js)"\)/)[1];
  const previous = code.replaceAll(chunk,"jobs-retired.js");
  assert.notEqual(previous,code);
  const sri = text => "sha256-"+createHash("sha256").update(text).digest("base64");
  const html = raw.replaceAll(sri(code),sri(previous));
  if (mode==="full") assert.notEqual(raw,html);
  const primary = mode==="primary" ? "control" : "candidate";
  // Keep the actual local origins, including the browser's network
  // address-space classification for module preload requests.
  fixture.initialFiles = new Map([
    [primary+"/",{body:html,type:"text/html; charset=utf-8"}],
    [(mode==="full"?"mirror":primary)+entry,{body:previous,type:"text/javascript"}],
  ]);
}

async function inspect(browser, fixture, mode, scenario) {
  const base = mode==="primary" ? fixture.control : fixture.candidate;
  const context = await browser.newContext({ ...phoneContext(browser),serviceWorkers:"block" });
  await isolate(context, fixture);
  const page = await context.newPage();
  const errors = [], documents = [];
  const webkit = browser.browserType().name()==="webkit";
  let manualReload = false;
  let injected=0;
  page.setDefaultTimeout(9500);
  page.on("pageerror", e=>errors.push(e.message.slice(0,200)));
  page.on("request", r=>{
    if (r.isNavigationRequest() && r.frame()===page.mainFrame()) documents.push(new URL(r.url()).pathname);
  });
  const preview = scenario.endsWith("preview");
  const missing = preview?/^\/assets\/job-quick-preview-dialog-[^/]+\.js$/:/^\/assets\/jobs-[^/]+\.js$/;
  try {
    if (scenario==="version-change") await earlierHome(fixture,mode);
    await page.goto(base+(preview?"/jobs":"/"),{ waitUntil:"domcontentloaded" });
    await page.waitForFunction(ready);
    await page.waitForLoadState("networkidle");
    fixture.initialFiles = undefined;
    await page.evaluate(()=>{
      localStorage.setItem("ka-fixture-copy","untouched");
      window.__previousTestDocument = true;
    });
    if (scenario!=="working-preview") {
      fixture.missing = name => {
        if (!missing.test(name) || (scenario==="one-miss" && injected)) return false;
        if (scenario==="version-change" && name!=="/assets/jobs-retired.js") return false;
        injected++;
        return true;
      };
    }
    const search=page.getByRole("searchbox",{name:"Search jobs",exact:true});
    if (preview) {
      await search.fill("Archer");
      await page.locator('a[href="/jobs/Archer"]:visible').first().click();
      const dialog=page.getByRole("dialog");
      if (scenario==="preview") {
        await dialog.getByText("Job preview unavailable",{exact:true}).waitFor();
        const link=dialog.getByRole("link",{name:"Open Archer"});
        assert.equal(await link.getAttribute("href"),"/jobs/Archer");
        assert.equal(await link.getAttribute("target"),"_blank");
        assert.equal(injected,1);
      } else {
        await dialog.getByRole("heading",{name:/Archer/}).waitFor();
        assert.equal(injected,0);
      }
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
      assert.equal(await search.inputValue(),"Archer");
      assert.deepEqual(documents,["/jobs"]);
    } else {
      await page.locator('a[href="/jobs"]:visible').first().click();
      // Wait for the new document, not the first error frame directly
      // before the automatic reload.
      await page.waitForFunction(()=>!window.__previousTestDocument && location.pathname==="/jobs" &&
        (document.querySelector("#root")?.dataset.clientRoute==="/jobs" || !!document.querySelector("[data-route-error]")));
      await page.waitForLoadState("networkidle");
      const failed=page.locator("[data-route-error]");
      assert.deepEqual(documents,["/","/jobs"]);
      if (scenario==="persistent-miss" || (webkit && scenario==="one-miss" && await failed.count())) {
        manualReload = true;
        assert.equal(await failed.getAttribute("data-route-error"),"download");
        assert.ok(await page.getByRole("button",{name:"Search site",exact:true}).isVisible());
        assert.equal(await failed.getByRole("link",{name:"All tools"}).getAttribute("href"),"/");
        // WebKit can reuse the failed module response on the next
        // document, without a second HTTP request for the same URL.
        if (scenario==="one-miss") assert.equal(injected,1);
        else assert.ok(injected===2 || (webkit && injected===1));
        // Retry immediately, including when WebKit cached the failure.
        assert.ok(await failed.isVisible());
        fixture.missing = undefined;
        await failed.getByRole("button",{name:"Reload page"}).click();
      } else {
        assert.equal(await failed.count(),0);
        assert.equal(injected,1);
      }
      await page.waitForFunction(ready);
      await search.waitFor();
      await search.fill("Archer");
      await page.locator('a[href="/jobs/Archer"]:visible').first().waitFor();
      assert.equal(documents.length,manualReload?3:2);
      assert.equal(documents.at(-1),"/jobs");
    }
    await page.waitForFunction(ready);
    assert.equal(await page.evaluate(()=>localStorage.getItem("ka-fixture-copy")),"untouched");
    assert.deepEqual(errors,[]);
    return {injected,documents,manualReload,copyIntact:true};
  } catch (error) {
    const state = await page.evaluate(()=>({
      ready:document.querySelector("#root")?.dataset.clientRoute,
      failed:document.querySelector("[data-route-error]")?.dataset.routeError,
      jobs:performance.getEntriesByType("resource").filter(e=>e.name.includes("/jobs-")).length,
    })).catch(()=>({closed:true}));
    console.error("Navigation failed",JSON.stringify({scenario,injected,manualReload,documents,state,errors}));
    throw error;
  } finally {
    fixture.initialFiles = undefined;
    fixture.missing = undefined;
    try { await page.close(); } finally { await context.close(); }
  }
}

await Promise.all(Object.entries(engines).map(async ([engine,type])=>{
  const browser=await type.launch(launchOptions(engine));
  try {
    for (const mode of ["media","full"]) {
      const fixture=await makeFixture({mode,verifiedFingerprint:report.fingerprint});
      try {
        report.fingerprint ??= fixture.manifest.fingerprint;
        assert.equal(report.fingerprint,fixture.manifest.fingerprint);
        await save();
        for (const host of (mode==="media"?["primary",mode]:[mode])) for (const scenario of scenarios) {
          const info={engine,mode:host,scenario};
          try { report.checks.push({...info,...await inspect(browser,fixture,host,scenario)}); }
          catch(error) {
            report.failures.push({...info,message:error.message.slice(0,240),line:error.stack.split("\n").find(x=>x.includes("at inspect"))});
          }
          await save();
          console.log(report.completed+"/"+report.total,engine,host,scenario,report.failures.length+" failed");
        }
      } finally {await fixture.close();}
    }
  } finally {await browser.close();}
}));
report.status=report.failures.length?"failed":"passed";
await save();
if(report.failures.length){console.error(JSON.stringify(report.failures));process.exitCode=1;}
