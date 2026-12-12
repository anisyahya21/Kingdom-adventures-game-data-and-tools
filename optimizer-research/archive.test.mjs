// Run with node --test optimizer-research/archive.test.mjs outside Actions.
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {pack} from "./index.mjs";

test("publish and verify first and subsequent immutable archives without a live database", async () => {
  const parent=mkdtempSync(join(tmpdir(),"ka-archive-test-"));
  const bare=join(parent,"remote.git");
  const work=join(parent,"source");
  const git=(...args)=>execFileSync("git",args,{stdio:["ignore","pipe","pipe"]});
  git("init","--bare",bare);
  git("init","-b","main",work);
  const old=process.cwd();
  process.chdir(work);
  git("remote","add","origin",bare);
  writeFileSync("README","website");
  git("add","README");
  git("-c","user.name=Tests","-c","user.email=test@example.com","commit","-m","Initial");
  const scenario="a".repeat(64);
  let page=0,broken=false;
  const original=globalThis.fetch;
  const saved={...process.env};
  try{
    Object.assign(process.env,{GITHUB_ACTIONS:"true",GITHUB_REPOSITORY:"anisyahya21/Kingdom-adventures-game-data-and-tools",
      GITHUB_REF:"refs/heads/main",ACTIONS_ID_TOKEN_REQUEST_URL:"https://identity.invalid/"});
    globalThis.fetch=async (url,opts)=>{
      if(String(url).includes("identity.invalid")) return Response.json({value:"example"});
      if(String(url).startsWith("https://raw.githubusercontent.com/")){
        const file=new URL(url).pathname.split("/").slice(-3);
        if(broken) return new Response("wrong bytes");
        return new Response(git("--git-dir="+bare,"show",file[0]+":packs/"+file[2]));
      }
      const x=JSON.parse(opts.body);
      if(x.op==="export") return Response.json(page>1?{empty:true}:{scenario,v:1,rows:[{build:String(page).repeat(64),stats:[1,2,3,4,5,6,7],rounds:Array(12).fill(0)}]});
      assert.equal(x.op,"retire");
      const rows=await pack(x.revision,x.digest,x.scenario);
      assert.equal(rows[0].build,String(page).repeat(64));
      page++;
      return Response.json({moved:1});
    };
    broken=true;
    await assert.rejects(import("./archive.mjs?bad"),/Archive verification/);
    assert.equal(page,0);
    broken=false;
    await import("./archive.mjs?good");
    assert.equal(page,2);
    assert.equal(git("--git-dir="+bare,"ls-tree","--name-only","-r","optimizer-archive","packs").toString().trim().split("\n").length,2);
    assert.equal(git("branch","--show-current").toString().trim(),"main");
  }finally{
    process.chdir(old);
    globalThis.fetch=original;
    process.env=saved;
  }
});
