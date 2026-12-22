import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, firefox } from "playwright-core";
import { dist } from "./release-assets.mjs";
import { makeFixture, isolate, launchOptions, ready } from "./migration-local.mjs";

const engines = { chromium, firefox };
const scenarios = ["one-miss", "persistent-miss", "preview", "working-preview"];
const output = path.join(dist, "stale-tabs.json");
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

async function inspect(browser, fixture, mode, scenario) {
  const base = mode==="primary" ? fixture.control : fixture.candidate;
  const context = await browser.newContext({ viewport:{width:390,height:844},serviceWorkers:"block" });
  await isolate(context, fixture);
  const page = await context.newPage();
  const errors = [], documents = [];
  let injected=0;
  page.setDefaultTimeout(9500);
  page.on("pageerror", e=>errors.push(e.message.slice(0,200)));
  page.on("request", r=>{
    if (r.isNavigationRequest() && r.frame()===page.mainFrame()) documents.push(new URL(r.url()).pathname);
  });
  const preview = scenario.endsWith("preview");
  const missing = preview?/^\/assets\/job-quick-preview-dialog-[^/]+\.js$/:/^\/assets\/jobs-[^/]+\.js$/;
  try {
    await page.goto(base+(preview?"/jobs":"/"),{ waitUntil:"domcontentloaded" });
    await page.waitForFunction(ready);
    await page.waitForLoadState("networkidle");
    await page.evaluate(()=>localStorage.setItem("ka-fixture-copy","untouched"));
    if (scenario!=="working-preview") {
      fixture.missing = name => {
        if (!missing.test(name) || (scenario==="one-miss" && injected)) return false;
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
      if (scenario==="persistent-miss") {
        const failed=page.locator("[data-route-error]");
        await failed.waitFor();
        await page.waitForLoadState("networkidle");
        assert.equal(await failed.getAttribute("data-route-error"),"download");
        assert.ok(await page.getByRole("button",{name:"Search site",exact:true}).isVisible());
        assert.equal(await failed.getByRole("link",{name:"All tools"}).getAttribute("href"),"/");
        assert.deepEqual(documents,["/","/jobs"]);
        assert.equal(injected,2);
        fixture.missing = undefined;
        await failed.getByRole("button",{name:"Reload page"}).click();
      } else {
        await search.waitFor();
        assert.equal(injected,1);
      }
      await search.fill("Archer");
      await page.locator('a[href="/jobs/Archer"]:visible').first().waitFor();
      assert.equal(documents.length,scenario==="one-miss"?2:3);
      assert.equal(documents.at(-1),"/jobs");
    }
    await page.waitForFunction(ready);
    assert.equal(await page.evaluate(()=>localStorage.getItem("ka-fixture-copy")),"untouched");
    assert.deepEqual(errors,[]);
    return {injected,documents,copyIntact:true};
  } finally {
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
