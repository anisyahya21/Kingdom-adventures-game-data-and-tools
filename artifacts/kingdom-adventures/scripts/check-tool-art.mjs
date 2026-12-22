import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import pngjs from "pngjs";
import { atlasNames, packAtlas } from "./package-tool-art.mjs";

const { PNG } = pngjs;
const root = path.resolve(import.meta.dirname, "..");

export async function checkToolArt(output) {
  let regions = 0, pixels = 0;
  for (const name of atlasNames) {
    const data = JSON.parse(await readFile(path.join(root, "src/components/ka", name)));
    for (const atlas of data.source ? [data] : Object.values(data)) {
      const pub = path.join(root, "public");
      const original = PNG.sync.read(await readFile(path.join(pub, atlas.source)));
      const packed = await packAtlas(atlas, pub, () => {});
      for (const [key, tile] of Object.entries(packed.tiles)) {
        const [x,y,w,h] = atlas.regions[key];
        const image = PNG.sync.read(await readFile(path.join(output, tile.source)));
        assert.ok(tile.x <= x && tile.y <= y && tile.x + image.width >= x + w && tile.y + image.height >= y + h);
        for (let j = 0; j < image.height; j++) {
          const start = ((tile.y + j) * original.width + tile.x) * 4;
          const row = image.data.subarray(j * image.width * 4, (j+1) * image.width * 4);
          assert.ok(row.equals(original.data.subarray(start, start + row.length)), key + " pixel mismatch");
        }
        regions++;
        pixels += w * h;
      }
    }
  }
  return { regions, pixels, allSourcePixelsMatch: true };
}
