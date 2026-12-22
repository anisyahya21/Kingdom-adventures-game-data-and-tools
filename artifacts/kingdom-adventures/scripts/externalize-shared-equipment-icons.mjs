import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const iconDirectory = "static-v/shared-equipment-icons/";
const iconPrefix = "/" + iconDirectory;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// The API's on-disk fixture also contains device sync and workspace state.
// Only reference tables and the public equipment change log belong in JS.
const referenceKeys = [
  "overrides", "slotAssignments", "equipIcons", "statIcons", "weaponTypes",
  "weaponCategories", "history", "monsters", "weeklyConquest", "jobs", "pairs", "skills",
];

/** Preserve every original PNG byte and reuse a single file for aliases. */
export function externalizeEquipmentIcons(shared) {
  const assets = new Map();
  const equipIcons = Object.fromEntries(
    Object.entries(shared.equipIcons ?? {}).map(([key, value]) => {
      const prefix = "data:image/png;base64,";
      if (typeof value !== "string" || !value.startsWith(prefix)) return [key, value];
      const bytes = Buffer.from(value.slice(prefix.length), "base64");
      if (!bytes.subarray(0, pngSignature.length).equals(pngSignature)) return [key, value];
      const hash = createHash("sha256").update(bytes).digest("hex");
      const fileName = iconDirectory + hash + ".png";
      assets.set(fileName, bytes);
      return [key, "/" + fileName];
    }),
  );
  const reference = Object.fromEntries(referenceKeys.map((key) => [key, shared[key]]));
  return { reference: { ...reference, equipIcons }, assets };
}

export function externalizeSharedEquipmentIcons() {
  let config;
  let sharedFile;
  let devAssets = new Map();

  return {
    name: "externalize-shared-equipment-icons",
    enforce: "pre",
    configResolved(value) {
      config = value;
      sharedFile = path.resolve(config.root, "../api-server/data/ka_shared.json");
    },
    configureServer(server) {
      devAssets = externalizeEquipmentIcons(JSON.parse(readFileSync(sharedFile, "utf8"))).assets;
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
        if (!pathname.startsWith(iconPrefix)) return next();
        const bytes = devAssets.get(pathname.slice(1));
        if (!bytes) {
          response.statusCode = 404;
          return response.end();
        }
        response.setHeader("Content-Type", "image/png");
        response.setHeader("Content-Length", bytes.length);
        response.end(bytes);
      });
    },
    transform(code, id) {
      if (id.includes("?") || path.normalize(id) !== path.normalize(sharedFile)) return null;
      const { reference, assets } = externalizeEquipmentIcons(JSON.parse(code));
      if (config.command === "build") {
        for (const [fileName, source] of assets) this.emitFile({ type: "asset", fileName, source });
      } else {
        devAssets = assets;
      }
      return { code: JSON.stringify(reference), map: null };
    },
  };
}
