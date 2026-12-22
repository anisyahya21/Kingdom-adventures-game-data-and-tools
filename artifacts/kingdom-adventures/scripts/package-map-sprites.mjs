import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { completeSprite } from "./sprite-png.mjs";

// The map, conquest and builder use the same terrain pipeline. Package only
// the PNGs requested by all three, retaining their encoded image data.
// No image is decoded until the renderer asks for that specific sprite.
export async function makeMapSprites(publicDir) {
  const names = JSON.parse(await readFile(new URL("./map-sprites.json",import.meta.url),"utf8"));
  if (!names.length || new Set(names).size !== names.length) throw Error("Invalid map sprite list");
  const parts = new Array(names.length);
  let index = 0;
  const workers = Math.max(1,Math.min(16,Math.floor(availableParallelism()*0.8)));
  await Promise.all(Array.from({length:workers}, async () => {
    while (index < names.length) {
      const i = index++;
      if (!/^(?:building|wall|chip|nature|game_2)\/[\w.-]+\.png$/.test(names[i])) throw Error("Invalid map sprite name");
      const file = await readFile(path.join(publicDir,"world-assets",names[i]));
      if (file.readUInt32BE(0) !== 0x89504e47) throw Error("Expected PNG " + names[i]);
      parts[i] = completeSprite(file,names[i]);
    }
  }));
  const header = Buffer.from(JSON.stringify(names.map((name,i) => [name,parts[i].length])));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(header.length);
  const bytes = Buffer.concat([size,header,...parts]);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { fileName:"static-v/map-sprites/"+sha256+".bin", bytes, sha256 };
}

export function mapSpriteAsset() {
  let asset;
  return {
    name:"map-sprite-asset",
    apply:"build",
    async config(config) {
      const root = config.root || path.resolve(import.meta.dirname,"..");
      asset = await makeMapSprites(path.resolve(root,config.publicDir || "public"));
      const descriptor = { src:"/"+asset.fileName, sha256:asset.sha256 };
      return { define:{ __MAP_SPRITE_PACK__:JSON.stringify(descriptor) } };
    },
    buildStart() {
      this.emitFile({ type:"asset",fileName:asset.fileName,source:asset.bytes });
    },
  };
}
