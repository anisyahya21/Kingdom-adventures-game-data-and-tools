import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdirSync, writeFileSync, mkdtempSync} from "node:fs";
import {gzipSync,gunzipSync} from "node:zlib";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";
const api="https://br-empty-brook-bgitqm4z-optimizer.compute.c-9.eu-central-1.aws.neon.tech/v1";
const repo="anisyahya21/Kingdom-adventures-game-data-and-tools";
const branch="optimizer-archive";
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const git=(...args)=>execFileSync("git",args,{encoding:"utf8"}).trim();

export function compress(data) {
  assert.equal(data.v,1);
  assert.match(data.scenario,/^[a-f0-9]{64}$/);
  assert(data.rows.length>0&&data.rows.length<=2048);
  const bytes=gzipSync(JSON.stringify(data),{level:9});
  assert.deepEqual(JSON.parse(gunzipSync(bytes)),data);
  return {bytes,digest:hash(bytes)};
}
async function request(op, params={}){
  const tokenUrl=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  tokenUrl.searchParams.set("audience","ka-optimizer-archive");
  const res=await fetch(tokenUrl,{headers:{authorization:"Bearer "+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
  if (!res.ok) throw Error("Workflow identity unavailable");
  const {value}=await res.json();
  const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+value},
    body:JSON.stringify({op,...params}),signal:AbortSignal.timeout(30000)});
  if(!r.ok) throw Error(op+" failed ("+r.status+")");
  return r.json();
}

async function archive(){
  const path=mkdtempSync(join(tmpdir(),"research-"));
  let ready=false;
  for(let i=0;i<20;i++){
    const data=await request("export");
    if (data.empty){console.log("No remaining results older than seven days.");return;}
    const {digest,bytes}=compress(data);
    if(!ready){
      const remote=git("ls-remote","--heads","origin","refs/heads/"+branch);
      if(remote){
        git("fetch","--depth=1","origin",branch);
        git("worktree","add","--detach",path,"FETCH_HEAD");
      }else{
        git("worktree","add","--detach","--no-checkout",path,"HEAD");
        git("-C",path,"switch","--orphan",branch);
        writeFileSync(join(path,"vercel.json"),JSON.stringify({git:{deploymentEnabled:false}})+"\n");
        git("-C",path,"add","vercel.json");
      }
      mkdirSync(join(path,"packs"),{recursive:true}); ready=true;
    }
    const filename="packs/"+digest+".json.gz";
    writeFileSync(join(path,filename),bytes);
    git("-C",path,"add",filename);
    if(git("-C",path,"diff","--cached","--name-only")){
      git("-C",path,"-c","user.name=github-actions[bot]","-c","user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "commit","-m","Archive "+data.rows.length+" optimizer results [skip ci]");
      git("-C",path,"push","origin","HEAD:refs/heads/"+branch);
    }
    const revision=git("-C",path,"rev-parse","HEAD");
    assert.equal(git("ls-remote","--heads","origin","refs/heads/"+branch).split(/\s/)[0],revision);
    const url="https://raw.githubusercontent.com/"+repo+"/"+revision+"/"+filename;
    const copy=await fetch(url,{signal:AbortSignal.timeout(20000)});
    if(!copy.ok || hash(Buffer.from(await copy.arrayBuffer()))!==digest) throw Error("Archive verification pending. Neon retained.");
    const result=await request("retire",{revision,digest,scenario:data.scenario});
    console.log("Verified",digest,"moved",result.moved);
    if(!result.moved) return;
  }
}
if(process.env.GITHUB_ACTIONS==="true" && process.env.GITHUB_REPOSITORY===repo && process.env.GITHUB_REF==="refs/heads/main") await archive();
