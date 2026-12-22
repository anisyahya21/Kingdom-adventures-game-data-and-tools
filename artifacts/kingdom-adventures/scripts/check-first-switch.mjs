import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { engines, phoneContext, reportPrefix } from "./migration-browsers.mjs";
import { dist } from "./release-assets.mjs";
import { fetchPrevious, packPrevious, previousEntry, previousFiles, previousPackage, previousVersion, stagePrevious } from "./previous-client.mjs";
import { makeFixture, mapReady, ready, root, launchOptions, isolate } from "./migration-local.mjs";

const previous = process.env.KA_PREVIOUS_PUBLIC_DIR;
if (!previous || !path.isAbsolute(previous)) throw Error("Set KA_PREVIOUS_PUBLIC_DIR to the local public output of 5dbc3799");
const output = path.join(dist,reportPrefix+"first-switch.json");
const started = Date.now();
const report = {status:"running",total:Object.keys(engines).length,checks:[],failures:[]};
async function save() {
  report.completed = report.checks.length+report.failures.length;
  report.percent = report.completed*100/report.total;
  report.elapsedSeconds=(Date.now()-started)/1000;
  await writeFile(output,JSON.stringify(report,null,2));
}
const fixture=await makeFixture({mode:"media"});
report.fingerprint=fixture.manifest.fingerprint;

async function stage() {
  const temp=fixture.dir;
  const handoff=await packPrevious(previous,temp);
  const local=await readFile(path.join(temp,previousPackage));
  assert.deepEqual(local,await readFile(path.join(dist,"pages-assets",previousPackage)));
  const damaged=Buffer.from(local);
  damaged[damaged.length-5]^=1;
  assert.throws(()=>previousFiles(damaged));
  const files=await fetchPrevious(fixture.mirror);
  assert.equal(files.has(previousEntry),false);
  const folder=path.join(temp,"assets");
  await mkdir(folder,{recursive:true});
  const current=new Set(await readdir(path.join(root,"assets")));
  const reuse=[...files.keys()].filter(name=>current.has(name));
  for (const name of reuse) await copyFile(path.join(root,"assets",name),path.join(folder,name));
  const collision=path.join(temp,"separate","assets");
  await mkdir(collision,{recursive:true});
  await writeFile(path.join(collision,reuse[0]),"current");
  await assert.rejects(stagePrevious(files,path.dirname(collision)),/collision/);
  const result=await stagePrevious(files,temp);
  assert.equal(result.reused,reuse.length);
  assert.equal((await stagePrevious(files,temp)).added,0);
  fixture.previousAssets=new Set([...files.keys()].map(name=>"/assets/"+name));
  const source=path.join(previous,"static-v",previousVersion);
  const list=(await readdir(source,{recursive:true,withFileTypes:true})).filter(d=>d.isFile())
    .map(d=>path.relative(source,path.join(d.parentPath,d.name)).split(path.sep).join("/"));
  let next=0,restored=0;
  await Promise.all(Array.from({length:10},async()=>{
    while (next<list.length) {
      const file=list[next++];
      const [old,now]=await Promise.all([readFile(path.join(source,file)),readFile(path.join(root,file))]);
      if (now.equals(old)) continue;
      if(file==="website_icons/preview.html") {
        assert.match(now.toString(),/loading="lazy"/);
        continue;
      }
      assert.equal(now.subarray(-4).toString("hex"),"ae426082",file);
      assert.ok(now.subarray(0,-4).equals(old),file);
      restored++;
    }
  }));
  return {...handoff,...result,previousEntryExcluded:true,corruptionRefused:true,collisionRefused:true,
    mediaPaths:list.length,restored,threads:10};
}

async function exercise(browser) {
  const url=fixture.candidate;
  const context=await browser.newContext({...phoneContext(browser),serviceWorkers:"block"});
  await isolate(context,fixture);
  await context.addCookies([{name:"ka_session",value:"switch-fixture",url,httpOnly:true}]);
  const page=await context.newPage();
  const problems=[],documents=[];
  page.setDefaultTimeout(18000);
  page.on("pageerror",error=>problems.push(error.message.slice(0,160)));
  page.on("request",r=>{if(r.isNavigationRequest() && r.frame()===page.mainFrame()) documents.push(new URL(r.url()).pathname);});
  page.on("response",response=>{
    if(response.status()>=400 && response.url().startsWith("http://")) problems.push(response.status()+" "+new URL(response.url()).pathname);
  });
  // The actual production bundle has a Render default for localhost.
  // Route it to the same loopback API as the new build.
  await page.addInitScript(()=>localStorage.setItem("kaApiBaseUrl",location.origin));
  const mounted=async name=>{
    await page.waitForFunction(path=>document.querySelector("#root")?.dataset.clientRoute===path,name);
    await page.waitForFunction(ready);
  };
  const openJobs=async()=>{
    await page.locator('a[href="/jobs"]:visible').first().click();
    await mounted("/jobs");
    await page.getByRole("searchbox",{name:"Search jobs",exact:true}).fill("Archer");
    await page.locator('a[href="/jobs/Archer"]:visible').first().waitFor();
  };
  try {
    fixture.previousRoot=previous;
    await page.goto(url+"/",{waitUntil:"domcontentloaded"});
    await mounted("/");
    await page.waitForLoadState("networkidle");
    assert.ok(fixture.logs.some(x=>x.name==="/assets/"+previousEntry));
    await page.evaluate(()=>localStorage.setItem("ka-switch-check","preserve"));
    const before=fixture.logs.length;
    fixture.previousRoot=undefined;
    await openJobs();
    await page.goBack();
    await mounted("/");
    await page.locator('a[href="/world-map-v2"]:visible').first().click();
    await mounted("/world-map-v2");
    await page.waitForFunction(mapReady);
    await page.waitForLoadState("networkidle");
    assert.deepEqual(documents,["/"],"Old tab unexpectedly reloaded");
    const old=fixture.logs.slice(before);
    const retained=old.filter(r=>fixture.previousAssets.has(r.name));
    const media=old.filter(r=>r.name.startsWith("/static-v/"+previousVersion+"/"));
    assert.ok(retained.some(r=>r.name==="/assets/jobs-BzZ-nndG.js"));
    assert.ok(media.length>50);
    const after=fixture.logs.length;
    await page.goto(url+"/",{waitUntil:"domcontentloaded"});
    await mounted("/");
    await page.waitForLoadState("networkidle");
    assert.ok(fixture.logs.slice(after).some(x=>x.kind==="mirror"));
    assert.ok(!fixture.logs.slice(after).some(x=>x.name==="/assets/"+previousEntry));
    // Roll back the host while the new home is already loaded. A new
    // chunk is gone, so the active client must reopen Jobs exactly once.
    fixture.previousRoot=previous;
    const atRollback=problems.length;
    assert.equal(atRollback,0,JSON.stringify(problems.slice(0,3)));
    await openJobs();
    await page.waitForLoadState("networkidle");
    assert.ok(problems.length>atRollback && problems.slice(atRollback).every(s=>/^404 \/assets\//.test(s)),JSON.stringify(problems.slice(-3)));
    assert.deepEqual(documents,["/","/","/jobs"]);
    assert.equal(await page.evaluate(()=>localStorage.getItem("ka-switch-check")),"preserve");
    assert.ok((await context.cookies(url)).some(c=>c.name==="ka_session" && c.value==="switch-fixture"));
    assert.ok(fixture.logs.every(x=>x.kind!=="mirror" || !x.cookie));
    return {oldLazyAssets:retained.length,oldMedia:media.length,oldJobsAndMap:true,expectedMissingOnRollback:problems.length,
      documents,accountCookie:true,localData:true,rollbackJobs:true};
  } finally {
    fixture.previousRoot=undefined;
    try{await page.close();}finally{await context.close();}
  }
}
try {
  report.staged=await stage();
  await save();
  for (const [engine,type] of Object.entries(engines)) {
    const browser=await type.launch(launchOptions(engine));
    try {
      fixture.logs.length=0;
      report.checks.push({engine,...await exercise(browser)});
    } catch (e) {
      report.failures.push({engine,message:e.message.slice(0,380),line:e.stack.split("\n").find(s=>s.includes("at exercise"))?.split(":").slice(-2)});
    } finally {await browser.close();}
    await save();
    console.log(report.completed+"/"+report.total,engine,report.failures.length+" failed");
  }
  report.status=report.failures.length?"failed":"passed";
  await save();
  if(report.failures.length){console.error(JSON.stringify(report.failures));process.exitCode=1;}
} finally {await fixture.close();}
