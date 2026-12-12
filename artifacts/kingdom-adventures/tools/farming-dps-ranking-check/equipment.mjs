import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { localSharedData } from "../../src/lib/local-shared-data.ts";
import { comparisonHerbs, comparisonWorkers } from "../../src/lib/dps-comparison-policy.ts";
import { axes, dpsReference } from "../../src/lib/dps-coverage.ts";
import { prepareEquipment, combine, mean, compareEquipment } from "../../src/lib/dps-comparison.ts";
globalThis.self = {};
const { runSample } = await import("../../src/workers/dps-comparison.worker.ts");
const file = path => readFileSync(new URL(path, import.meta.url));
const mod = new WebAssembly.Module(file("../../public/dps-05233abe3414.wasm"));
const w = new WebAssembly.Instance(mod, {wasi_snapshot_preview1: {
  random_get(p,n) {crypto.getRandomValues(new Uint8Array(w.memory.buffer,p,n));return 0},
  environ_get:()=>0,environ_sizes_get:()=>0,fd_write:()=>8,proc_exit:()=>{throw Error("exit")}
}}).exports;
for (const fixture of ["canonical-preparation-fixture", "canonical-samurai-preparation-fixture"]) {
  const { loadout: l, statsAll12, encounterId } = JSON.parse(file("../hosted-account-evidence-check/" + fixture + ".json"));
  const profile = { version:1, characters:[l], equipment:Object.fromEntries(l.equipment.map(x=>[x.name,x.level])), valuables:l.residentStatItems };
  const build = { characterId:l.id, stats:statsAll12, skills:l.skills, picks:l.equipment.map(x=>({item:x.name,level:x.level})) };
  const input = prepareEquipment(build, profile, localSharedData, encounterId);
  const test = (start,end) => runSample(w, {input,encounter:encounterId,start,end});
  const all=test(0,8);
  console.log(fixture,encounterId,all);
  assert.ok(all.sample);
  assert.deepEqual(combine(test(0,4).sample,test(4,8).sample),all.sample);
  input.expectedStats[13]++;
  assert.match(test(0,1).error,/differ/);
}
assert.equal(comparisonHerbs({allowConsumables:false,holyHerbLimit:10}),0);
assert.equal(comparisonHerbs({allowConsumables:true,holyHerbLimit:999}),16);
assert.equal(comparisonWorkers(3269,28,8),6);
assert.equal(comparisonWorkers(3269,8,4),2);
assert.equal(comparisonWorkers(1,28,8),1);
const {loadout:l}=JSON.parse(file("../hosted-account-evidence-check/canonical-preparation-fixture.json"));
const stats={hp:3914,mp:1646,def:1384,atk:229,spd:393,lck:396,dex:18};
const refs={references:[axes.map(k=>stats[k]).concat([128,35]),axes.map(k=>stats[k]).concat([128,20])]};
assert.equal(dpsReference(refs,stats).row[8],35);
assert.equal(dpsReference(refs,{...stats,mp:1645}).row,null);
const picks=[["E/ Hat (B)",1],["S/ Golden Club",1],["S/ Mirror Shield",99],["A/ Royal Robe",90],["B/ Red Ribbon",19]]
  .map(([item,level])=>({item,level}));
const input=prepareEquipment({characterId:l.id,stats,picks,skills:[]},
  {version:1,characters:[l],valuables:l.residentStatItems,equipment:Object.fromEntries(picks.map(x=>[x.item,x.level]))},localSharedData,19);
const wairo=(start,end,herbs)=>runSample(w,{input,encounter:19,start,end,herbs}).sample;
const limit=comparisonHerbs({allowConsumables:true,holyHerbLimit:10});
assert.deepEqual(combine(wairo(0,4,limit),wairo(4,32,limit)),{n:32,sum:1228,squares:71362,best:151,wins:32,unresolved:0});
assert.deepEqual(wairo(0,32,0),{n:32,sum:51,squares:257,best:13,wins:30,unresolved:2});
assert.throws(()=>wairo(0,1,17),/Holy Herb/);
console.log("PASS Wairo Extreme on matched seeds with ten Holy Herbs and with consumables off");
const row = sum => ({sample:{sum,n:32,wins:30,unresolved:0},risk:false,levels:0});
assert.equal(mean({...row(999).sample,unresolved:1}),null);
const list = Array.from({length:66},(_,i)=>row(i));
list.sort(compareEquipment);
assert.equal(list[0].sample.sum,65);
assert.equal(list.at(-1).sample.sum,0);
assert.ok(compareEquipment(row(0),{levels:0,risk:false})<0);
const richer = row(120), safer = row(60);
safer.sample.wins = 32;
assert.ok(compareEquipment(richer, safer) < 0);
assert.ok(compareEquipment(richer, safer, true) > 0);
assert.ok(compareEquipment({...row(500),sample:{...row(500).sample,unresolved:1}},safer)>0);
assert.ok(compareEquipment({...row(99),levels:20},row(99))>0);
console.log("PASS equipment setup, matched seeds, stat drift, incomplete samples and global ranking");
