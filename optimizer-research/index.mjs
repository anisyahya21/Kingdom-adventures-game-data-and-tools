import {createHash, createPublicKey, verify} from "node:crypto";
import {gunzipSync} from "node:zlib";

const repo = "anisyahya21/Kingdom-adventures-game-data-and-tools";
const issuer = "https://token.actions.githubusercontent.com";
const key = /^[0-9a-f]{64}$/;
const isKey = k => typeof k === "string" && key.test(k);
const digest = data => createHash("sha256").update(data).digest("hex");
const reply = (value, status = 200) => Response.json(value, {status, headers:{"Cache-Control":"no-store"}});
const array = v => typeof v === "string" ? JSON.parse("[" + v.slice(1,-1) + "]") : v;
const record = r => ({build:r.build, stats:array(r.stats), rounds:array(r.rounds).map(Number)});
const trustedOrigin = "https://kingdom-adventures-community-tools.vercel.app";
const cache = new Map();

async function sql(query, params) {
  const db = process.env.RESEARCH_DB;
  const r = await fetch("https://" + new URL(db).hostname + "/sql", {
    method:"POST", headers:{"Content-Type":"application/json","Neon-Connection-String":db},
    body:JSON.stringify({query,params}),signal:AbortSignal.timeout(6000),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.code === "22023" ? "invalid" : "database");
  return result.rows;
}

async function workflow(req) {
  const token = (req.headers.get("authorization") || "").match(/^Bearer ([\w.-]+)$/)?.[1];
  if (!token || token.length>12000) return false;
  try {
    const [head,body,sig,extra]=token.split(".");
    const parse = part => JSON.parse(Buffer.from(part,"base64url").toString());
    const h=parse(head), claims=parse(body), now=Date.now()/1000;
    if (extra!==undefined || h.alg!=="RS256" || claims.iss!==issuer || claims.aud!=="ka-optimizer-archive"
        || !(claims.exp>now && claims.nbf<=now) || claims.repository!==repo
        || claims.workflow_ref!==repo+"/.github/workflows/optimizer-archive.yml@refs/heads/main"
        || claims.ref!=="refs/heads/main" || !["schedule","workflow_dispatch","push"].includes(claims.event_name)) return false;
    const res=await fetch(issuer+"/.well-known/jwks",{signal:AbortSignal.timeout(4500)});
    const jwk=(await res.json()).keys.find(k=>k.kid===h.kid && k.kty==="RSA");
    return !!jwk && verify("RSA-SHA256",Buffer.from(head+"."+body),createPublicKey({key:jwk,format:"jwk"}),Buffer.from(sig,"base64url"));
  } catch {return false;}
}

export async function pack(revision, hash, scenario) {
  if (!/^[a-f0-9]{40}$/.test(revision) || !isKey(hash)) throw Error("invalid");
  const res=await fetch("https://raw.githubusercontent.com/"+repo+"/"+revision+"/packs/"+hash+".json.gz",
    {signal:AbortSignal.timeout(4500), redirect:"error"});
  if(!res.ok) throw Error("unavailable");
  const bytes=Buffer.from(await res.arrayBuffer());
  if(bytes.length>1048576 || digest(bytes)!==hash) throw Error("archive checksum");
  const data=JSON.parse(gunzipSync(bytes,{maxOutputLength:2097152}));
  if(data.v!==1 || data.scenario!==scenario || !Array.isArray(data.rows) || data.rows.length>2048) throw Error("invalid");
  return data.rows;
}

async function archive(req,x) {
  if(!await workflow(req)) return reply({},403);
  if(x.op==="export"){
    const rows=await sql("select * from research.next_pack()",[]);
    return reply(rows.length?{v:1,scenario:rows[0].scenario,rows:rows.map(record)}:{empty:true});
  }
  if(!isKey(x.scenario)) return reply({},400);
  const rows=await pack(x.revision,x.digest,x.scenario);
  const [result]=await sql("select research.retire($1,$2::jsonb,$3,$4) as moved",
    [x.scenario,JSON.stringify(rows),x.digest,x.revision]);
  return reply({moved:Number(result.moved)});
}

function valid(row) {
  return row && isKey(row.build) && Object.keys(row).length===3 &&
    Array.isArray(row.stats) && row.stats.length===7 && row.stats.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=2147483647) &&
    Array.isArray(row.rounds) && [12,16,20].includes(row.rounds.length) &&
    row.rounds.every(n=>Number.isSafeInteger(n)&&n>=0);
}

async function lookup(scope, keys) {
  const ids="{"+keys.join(",")+"}";
  const rows=await sql("select * from research.lookup($1,$2::text[])",[scope,ids]);
  const hits=new Map(rows.map(r=>[r.build,array(r.rounds).map(Number)]));
  const missing=keys.filter(k=>hits.get(k)?.length!==20);
  if(missing.length){
    const prefixes="{"+missing.map(k=>parseInt(k.slice(0,8),16)|0).join(",")+"}";
    const refs=await sql("select * from research.packs_for($1,$2::int[])",[scope,prefixes]);
    const wanted=new Set(missing);
    for(let i=0;i<refs.length;i+=4){
      const packs=await Promise.all(refs.slice(i,i+4).map(async p=>{
        if(cache.has(p.digest)) return cache.get(p.digest);
        try{
          const data=await pack(p.revision,p.digest,scope);
          if(cache.size>=8) cache.delete(cache.keys().next().value);
          cache.set(p.digest,data);
          return data;
        }catch{return [];}
      }));
      for(const rows of packs) for(const r of rows){
        if(wanted.has(r.build) && valid(r) && (hits.get(r.build)?.length??0)<r.rounds.length) hits.set(r.build,r.rounds);
      }
    }
  }
  return reply({hits:[...hits]});
}

let minute=0, calls=0;
export default {async fetch(req){
  if(req.method!=="POST") return reply({},405);
  if(Number(req.headers.get("content-length"))>131072) return reply({},413);
  if(!req.headers.get("content-type")?.startsWith("application/json")) return reply({},415);
  const now=Math.floor(Date.now()/60000);
  if(now!==minute){minute=now;calls=0;}
  if(++calls>600) return reply({},429);
  try{
    const body=await req.text();
    if(body.length>131072) return reply({},413);
    const x=JSON.parse(body);
    if(x?.op==="export"||x?.op==="retire") return await archive(req,x);
    const origin=req.headers.get("origin");
    if(origin && origin!==trustedOrigin) return reply({},403);
    if(!isKey(x?.scenario)) return reply({},400);
    if(x.op==="targets"){
      const rows=await sql("select * from research.suggestions($1,128)",[x.scenario]);
      return reply({targets:rows.map(r=>[...array(r.stats),Number(r.total),Number(r.best),Number(r.wins)])});
    }
    if(x.op==="lookup"&&Array.isArray(x.keys)&&x.keys.length>0&&x.keys.length<=128&&x.keys.every(isKey))
      return await lookup(x.scenario,x.keys);
    if(x.op==="save"&&Array.isArray(x.rows)&&x.rows.length>0&&x.rows.length<=128&&x.rows.every(valid)){
      const [row]=await sql("select research.save($1,$2::jsonb) as saved",[x.scenario,JSON.stringify(x.rows)]);
      return reply({saved:Number(row.saved)});
    }
    return reply({},400);
  }catch(e){return reply({},e instanceof SyntaxError||e.message==="invalid"?400:503);}
}};
