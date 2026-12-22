import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import pngjs from "pngjs";

const { PNG } = pngjs;
export const atlasNames = ["home-artwork-atlases.json", "tool-specialty-atlas.json", "tool-correction-atlas.json"];

// Bundle only the pixels needed for each existing SVG viewport. Keep a
// 16-pixel aligned border for the browser's downsampling filter. No rescaling,
// quantization or changes to the original artwork or clipping coordinates.
export async function packAtlas(atlas, publicDir, emit) {
  const sheet = PNG.sync.read(await readFile(path.join(publicDir, atlas.source)));
  if (sheet.width !== atlas.width || sheet.height !== atlas.height) throw Error("Atlas dimensions changed for " + atlas.source);
  const tiles = {};
  for (const [key, [left, top, w, h]] of Object.entries(atlas.regions)) {
    if (![left,top,w,h].every(Number.isInteger) || left < 0 || top < 0 || w < 1 || h < 1 ||
        left + w > sheet.width || top + h > sheet.height) throw Error("Invalid artwork bounds for " + key);
    const x = Math.max(0, Math.floor(left / 16) * 16 - 16);
    const y = Math.max(0, Math.floor(top / 16) * 16 - 16);
    const width = Math.min(sheet.width, Math.ceil((left + w) / 16) * 16 + 16) - x;
    const height = Math.min(sheet.height, Math.ceil((top + h) / 16) * 16 + 16) - y;
    const tile = new PNG({ width, height });
    PNG.bitblt(sheet, tile, x, y, width, height, 0, 0);
    const bytes = PNG.sync.write(tile, { deflateLevel: 8 });
    const sha = createHash("sha256").update(bytes).digest("hex");
    const fileName = "static-v/tool-art/" + sha + ".png";
    emit(fileName, bytes);
    tiles[key] = { source: "/" + fileName, x, y, width, height };
  }
  return { ...atlas, tiles };
}

export function packageToolArtwork() {
  let config;
  return {
    name: "package-tool-artwork", apply: "build", enforce: "pre",
    configResolved(value) { config = value; },
    async transform(code, id) {
      if (!atlasNames.includes(path.basename(id)) ||
          path.dirname(path.normalize(id)) !== path.resolve(config.root, "src/components/ka")) return null;
      const data = JSON.parse(code);
      const pack = atlas => {
        this.addWatchFile(path.join(config.publicDir, atlas.source));
        return packAtlas(atlas, config.publicDir, (fileName, source) =>
          this.emitFile({ type: "asset", fileName, source }));
      };
      if (data.source) return { code: JSON.stringify(await pack(data)), map: null };
      for (const name of Object.keys(data)) data[name] = await pack(data[name]);
      return { code: JSON.stringify(data), map: null };
    },
  };
}
