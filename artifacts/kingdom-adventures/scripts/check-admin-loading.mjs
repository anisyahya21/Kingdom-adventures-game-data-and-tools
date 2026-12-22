// A slow account overview must not block a report. A stale report must
// never overwrite another period or remain visible following a denial.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { engines, phoneContext, reportPrefix } from "./migration-browsers.mjs";
import { dist } from "./release-assets.mjs";
import { makeFixture, launchOptions, isolate } from "./migration-local.mjs";

const results = [];
const sample = views => ({
  from:"2026-03-05",to:"2026-03-05",today:"2026-03-05",firstDate:"2025-01-01",
  timezone:"Europe/Berlin",fromInstant:null,toInstant:null,unavailableDays:0,
  totals:{views,uniqueVisitors:7,sessions:8,signedInUsers:2},
  previous:{from:"2026-03-04",to:"2026-03-04",views:18,uniqueVisitors:12,complete:true},
  daily:[{date:"2026-03-05",views,uniqueVisitors:7,signedInUsers:2}],
  pages:[{route:"/jobs",views}],tools:[{toolSlug:"jobs",views}],
});
const overview = {users:743,activeSessions:34,reminderSubscriptions:8,guides:11};
for (const [engine, browserType] of Object.entries(engines)) {
  const overviewGate = Promise.withResolvers(), weekGate = Promise.withResolvers();
  let requests = 0, summaries = 0, guest = false, reject = false;
  const fixture = await makeFixture({
    mode: "media",
    api: async (req,res,name) => {
      const url = new URL(req.url,"http://localhost");
      const reply = (value,status=200) => {
        if (!res.destroyed) {
          res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"private, no-store"});
          res.end(JSON.stringify(value));
        }
        return true;
      };
      if (name === "/ka-api/auth/session" && !guest)
        return reply({authenticated:true,guest:false,user:{id:"local-fixture",displayName:"Local",isAdmin:true,gameAccounts:[]}});
      if (name.endsWith("/ka/admin/overview")) {
        summaries++;
        await overviewGate.promise;
        return url.searchParams.get("accountsOnly")==="1" ? reply(overview) : reply({},400);
      }
      if (!name.endsWith("/ka/admin/analytics")) return false;
      requests++;
      if (reject) return reply({error:"Admin access required."},403);
      if (url.searchParams.get("days")==="7") {
        await weekGate.promise;
        return reply(sample(717));
      }
      if (url.searchParams.get("days")==="90") return reply({error:"Temporary report outage."},503);
      return reply(sample(url.searchParams.get("hours")==="24" ? 242 : 303));
    },
  });
  const errors = [];
  let browser;
  try {
    browser = await browserType.launch(launchOptions(engine));
    const context = await browser.newContext({...phoneContext(browser),serviceWorkers:"block"});
    await isolate(context, fixture);
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message));
    page.setDefaultTimeout(10000);
    const click = name => page.getByRole("button",{name,exact:true}).click();
    const visible = text => page.getByText(text,{exact:true}).first().waitFor();
    await page.goto(fixture.candidate+"/admin",{waitUntil:"domcontentloaded"});
    await visible("303");
    assert.equal(summaries,1);
    assert.equal(await page.getByText("743",{exact:true}).count(),0);
    overviewGate.resolve();
    await visible("743");
    const pending = page.waitForRequest(r=>r.url().endsWith("/admin/analytics?days=7"));
    await click("1 week");
    await pending;
    await click("24 hours");
    await visible("242");
    weekGate.resolve();
    await click("3 months");
    await page.getByText(/Temporary report outage/).first().waitFor();
    await visible("743");
    await click("Custom dates");
    await visible("Waiting for a date range.");
    assert.equal(requests,4);
    assert.equal(summaries,1);
    await click("1 month");
    await visible("303");
    const refreshed = page.waitForResponse(r=>r.url().includes("/admin/overview?accountsOnly=1") && r.ok())
      .catch(error => { console.error({requests,summaries,errors,sessionChecks: fixture.logs.filter(l=>l.name.endsWith("/auth/session")).length}); throw error; });
    await click("Refresh");
    await refreshed;
    await visible("743");
    await visible("303");
    assert.equal(summaries,2);
    reject=true;
    await click("24 hours");
    await visible("Admin access required");
    assert.equal(await page.getByText("743",{exact:true}).count(),0);
    const afterDenial = requests;
    guest=true;
    await page.reload({waitUntil:"domcontentloaded"});
    await visible("Admin access required");
    assert.equal(requests,afterDenial);
    assert.equal(summaries,2);
    assert.deepEqual(errors,[]);
    results.push({engine, firstReportBeforeSummary:true, independentFailures:true, supersededPeriod:true, customWithoutRequest:true, singleSummaryPerRefresh:true, guestAndRevocation:true,requests,summaries});
    console.log(JSON.stringify(results.at(-1)));
  } finally {
    weekGate.resolve(); overviewGate.resolve();
    await browser?.close();
    await fixture.close();
  }
}
await writeFile(path.join(dist,reportPrefix+"admin-loading.json"),JSON.stringify(results,null,2)+"\n");
