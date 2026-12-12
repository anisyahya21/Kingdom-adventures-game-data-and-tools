import benchmark from "@/game-data/dps-benchmark.json";
import type { EquipmentInput, Sample } from "./dps-comparison";
import type { ChestStrategyOption } from "./chest-strategy-targets";

export const checkpoints = [4,16,32,128,512];
type RecordRow = {build:string; stats:number[]; rounds:number[]};
export type ResearchEntry = {build:string; rounds:number[]; shared:number};
const recent = new Map<string,number[]>();
const versions = new Map<string,Promise<string>>();

async function hash(value:unknown) {
  const data = new TextEncoder().encode(JSON.stringify(value));
  const result = await crypto.subtle.digest("SHA-256",data);
  return Array.from(new Uint8Array(result),n=>n.toString(16).padStart(2,"0")).join("");
}

export function scenarioKey(encounter:number, herbs:number) {
  const name = encounter+":"+herbs;
  let key = versions.get(name);
  if(!key) {
    // Includes fixed supports, ordered seed pairs, engine and trigger policy.
    key = hash(["dps-05233abe3414","dps-only-herbs-v1",encounter,herbs,benchmark]);
    versions.set(name,key);
  }
  return key;
}

async function post(data:unknown, timeout=2500) {
  const abort = new AbortController();
  const timer = setTimeout(()=>abort.abort(),timeout);
  try {
    const res = await fetch("/optimizer-research/v1",{method:"POST",headers:{"Content-Type":"application/json"},
      credentials:"omit", body:JSON.stringify(data),signal:abort.signal});
    if(!res.ok) return null;
    return await res.json();
  } catch {return null;} finally {clearTimeout(timer);}
}

function remember(k:string, rounds:number[]) {
  if ((recent.get(k)?.length??0)>=rounds.length) return;
  if (recent.size>=2048) recent.delete(recent.keys().next().value!);
  recent.set(k,rounds.slice());
}

export async function researchTargets(encounter:number,herbs:number):Promise<ChestStrategyOption[]> {
  try {
    const scenario=await scenarioKey(encounter,herbs);
    const data=await post({op:"targets",scenario},1800);
    if(!Array.isArray(data?.targets)) return [];
    return data.targets.slice(0,24).flatMap((t:unknown)=>{
      if(!Array.isArray(t)||t.length!==10||!t.every(Number.isSafeInteger)) return [];
      const [,,,dex,atk,spd,lck,total,highest,wins]=t;
      return [{id:"community:"+scenario+":"+[atk,spd,lck,dex].join("-"),encounter,dex,atk,spd,lck,
        n:128,mean:total/128,highest,defeats:128-wins,source:"Community simulation",
        status:"Stat target only. Your actual build is compared separately."}];
    });
  } catch {return [];}
}

export async function lookupResearch(scenario:string,inputs:Map<string,EquipmentInput>,entries:Map<string,ResearchEntry>,stop:()=>boolean) {
  const missing=new Map<string,ResearchEntry[]>();
  const items=[...inputs];
  for(let i=0;i<items.length&&!stop();i+=128){
    await Promise.all(items.slice(i,i+128).map(async ([id,input])=>{
      // Hash the prepared synthetic fighter, never an account, name or inventory.
      const build=await hash([input.unit,input.expectedStats]);
      if(stop()) return;
      const rounds=recent.get(scenario+build)?.slice()??[];
      const entry={build,rounds,shared:rounds.length};
      entries.set(id,entry);
      if(rounds.length===20) return;
      if(!missing.has(build)) missing.set(build,[]);
      missing.get(build)!.push(entry);
    }));
  }
  const keys=[...missing.keys()];
  let next=0, failed=false;
  async function chunk(){
    while(next<keys.length&&!stop()&&!failed){
      const ids=keys.slice(next,next+128);next+=128;
      const data=await post({op:"lookup",scenario,keys:ids});
      if(!Array.isArray(data?.hits)){failed=true;return;}
      if(stop()) return;
      for(const [build,values] of data.hits){
        if(!Array.isArray(values)||![12,16,20].includes(values.length)) continue;
        const rounds=values.map(Number);
        if(!rounds.every(n=>Number.isSafeInteger(n)&&n>=0)) continue;
        for(const entry of missing.get(build)??[]){
          if(rounds.length<=entry.rounds.length) continue;
          entry.rounds=rounds.slice();entry.shared=rounds.length;
          remember(scenario+build,rounds);
        }
      }
    }
  }
  await Promise.all([chunk(),chunk()]);
}

export function checkpoint(entry:ResearchEntry|undefined,goal:number): Sample|undefined {
  const i=checkpoints.indexOf(goal)*4;
  if(!entry||i<0||entry.rounds.length<i+4) return;
  const [sum,squares,best,wins]=entry.rounds.slice(i,i+4);
  return {n:goal,sum,squares,best,wins,unresolved:0};
}

export function capture(entry:ResearchEntry|undefined,sample:Sample) {
  if(!entry||sample.unresolved||entry.rounds.length!==checkpoints.indexOf(sample.n)*4) return;
  entry.rounds.push(sample.sum,sample.squares,sample.best,sample.wins);
}

export async function share(scenario:string,entries:Map<string,ResearchEntry>,stats:(id:string)=>number[]) {
  const rows=new Map<string,RecordRow>();
  for(const [id,e] of entries){
    if(e.rounds.length<12 || e.rounds.length<=e.shared) continue;
    const row={build:e.build,stats:stats(id),rounds:e.rounds.slice()};
    rows.set(e.build,row);
    remember(scenario+e.build,row.rounds);
  }
  const batch=[...rows.values()];
  for(let i=0;i<batch.length;i+=128){
    const part=batch.slice(i,i+128);
    const result=await post({op:"save",scenario,rows:part},10000);
    if(result?.saved==null||result.saved<0) return;
    const lengths=new Map(part.map(r=>[r.build,r.rounds.length]));
    for(const entry of entries.values()) entry.shared=Math.max(entry.shared,lengths.get(entry.build)??0);
  }
}
