import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { completeSprite, validatePng } from "./sprite-png.mjs";
import { STATIC_DIRECTORIES, assetVersion } from "./version-static-assets.mjs";
import { checkToolArt } from "./check-tool-art.mjs";
import { dist } from "./release-assets.mjs";

const source = path.resolve(dist,"../public");
const output = path.join(dist,"public");
const version = await assetVersion(source);
const paths = (await readdir(output,{recursive:true})).filter(file=>file.endsWith(".png"));
assert.ok(paths.length > 1000);
const started = performance.now();
const report = { status:"running", version, total:paths.length, verified:0, restored:{}, restoredCopies:0 };
let cursor = 0;
await Promise.all(Array.from({ length:Math.max(1, Math.min(16, Math.floor(availableParallelism()*.8))) },async () => {
  while (cursor<paths.length) {
    const file = paths[cursor++];
    const png = await readFile(path.join(output,file));
    validatePng(png,file);
    assert.equal(completeSprite(png,file),png);
    const [group] = file.split(path.sep);
    if (STATIC_DIRECTORIES.includes(group) || group==="battle-assets") {
      const input = await readFile(path.join(source,file));
      assert.ok(png.subarray(0,input.length).equals(input),"Changed source bytes in " + file);
      const changed = input.length !== png.length;
      if (changed) {
        assert.equal(input.subarray(-8).toString("hex"),"0000000049454e44");
        assert.equal(png.subarray(input.length).toString("hex"),"ae426082");
        report.restored[group] = (report.restored[group] ?? 0)+1;
      }
      if (group!=="battle-assets") {
        const versioned = await readFile(path.join(output,"static-v",version,file));
        assert.deepEqual(versioned,png,file);
        if (changed) report.restoredCopies++;
      }
    }
    report.verified++;
  }
}));
assert.equal(report.verified,paths.length);
const sample = await readFile(path.join(output,"character_sprites/shadow/shadow.png"));
const truncated = sample.subarray(0,-4);
assert.throws(()=>validatePng(truncated,"missing end checksum"),/Incomplete/);
assert.deepEqual(completeSprite(truncated,"end"),sample);
const damaged = Buffer.from(truncated);
damaged[17] ^= 1;
assert.throws(()=>completeSprite(damaged,"corrupt"),/Invalid PNG chunk/);
assert.throws(()=>validatePng(sample.subarray(0,-5),"other"),/Incomplete/);
report.artwork = await checkToolArt(output);
report.status = "passed";
report.elapsedSeconds = (performance.now()-started)/1000;
await writeFile(path.join(dist,"sprite-png-check.json"),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
