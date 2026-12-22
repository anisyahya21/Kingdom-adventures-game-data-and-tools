import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { readdirSync, readFileSync } from "node:fs";
import { versionStaticAssets } from "./scripts/version-static-assets.mjs";
import { externalizeSharedEquipmentIcons } from "./scripts/externalize-shared-equipment-icons.mjs";
import { packageToolArtwork } from "./scripts/package-tool-art.mjs";
import { mapSpriteAsset } from "./scripts/package-map-sprites.mjs";

const rawPort = process.env.PORT ?? "5173";

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? "/";

// Ship the small optional sprite metadata with the map module. The dev
// server still reads individual files so artist edits are immediately visible.
function worldSpriteMetadata() {
  const files: Record<string, number[]> = {};
  for (const dir of ["chip", "nature", "building", "wall"]) {
    const root = path.join(import.meta.dirname, "public/world-assets", dir);
    for (const name of readdirSync(root).sort()) {
      // Some seb.inf entries name extensionless optional files. Preserve
      // exact names, including absences, instead of guessing an extension.
      if (!name.includes(".") || /\.(opt|seb)$/.test(name)) {
        files[dir + "/" + name] = [...readFileSync(path.join(root, name))];
      }
    }
  }
  return files;
}

export default defineConfig({
  base: basePath,
  // Worktrees may share installed dependencies, but each dev server needs its
  // own optimized React bundles to avoid mixing module instances across builds.
  cacheDir: path.resolve(import.meta.dirname, ".cache/vite"),
  optimizeDeps: { entries: ["index.html"] },
  plugins: await (async () => {
    const plugins = [
      externalizeSharedEquipmentIcons(),
      packageToolArtwork(),
      mapSpriteAsset(),
      react({ jsxImportSource: process.env.NODE_ENV === "production" ? "@/lib/asset-jsx" : "react" }),
      tailwindcss(), versionStaticAssets({ artwork: true }),
    ];

    try {
      const { default: runtimeErrorOverlay } = await import(
        "@replit/vite-plugin-runtime-error-modal"
      );
      plugins.push(runtimeErrorOverlay());
    } catch {
      // This plugin is available in Replit, but local installs may not include it.
    }

    if (
      process.env.NODE_ENV !== "production" &&
      process.env.REPL_ID !== undefined
    ) {
      try {
        const { cartographer } = await import("@replit/vite-plugin-cartographer");
        plugins.push(
          cartographer({
            root: path.resolve(import.meta.dirname, ".."),
          }),
        );
      } catch {
        // Local development can proceed without Replit-specific tooling.
      }

      try {
        const { devBanner } = await import("@replit/vite-plugin-dev-banner");
        plugins.push(devBanner());
      } catch {
        // Local development can proceed without Replit-specific tooling.
      }
    }

    return plugins;
  })(),
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  experimental: {
    renderBuiltUrl(file, { hostType }) {
      if (hostType !== "js" || !file.startsWith("assets/")) return;
      // Module preloads follow the importing module. Worker entrypoints must
      // remain on the page origin, even when the importing module is mirrored.
      if (/\.worker-[\w-]+\.js$/.test(file)) {
        return { runtime: `new URL(${JSON.stringify("/" + file)},self.location.origin).href` };
      }
      if (/\.(js|css)$/.test(file)) return { relative: true };
    },
  },
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Avoid separate HTTP requests for each shared navigation icon.
          if (id.includes("/node_modules/lucide-react/")) return "ui-icons";
        },
      },
    },
  },
  server: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: {
      /*
       * PASS 16 COMMAND 16.9: in development the page posts to the relative `/api/battle-run`,
       * which production serves from the Vercel Python function. Locally that path is forwarded to
       * the same handler run as a plain Python process (`BATTLE_RUNNER_PORT`, default 8787), so no
       * environment-dependent URL is ever hardcoded in the app.
       */
      "/api/battle-run": {
        target: `http://127.0.0.1:${process.env.BATTLE_RUNNER_PORT || 8787}`,
        changeOrigin: true,
      },
      /*
       * Local-only strategy-search jobs (2026-09-20). Same local runner process as battle-run;
       * the endpoints are transport only and refuse to invent scores while the engine module is
       * absent. Production keeps these routes unproxied (local-only feature).
       */
      "/api/strategy-search": {
        target: `http://127.0.0.1:${process.env.BATTLE_RUNNER_PORT || 8787}`,
        changeOrigin: true,
      },
      "^/ka(?:/|$)": {
        target: `http://localhost:${process.env.API_PORT || 3001}`,
        changeOrigin: true,
        // No rewrite: keep /ka for backend
      },
      "^/ka-api(?:/|$)": {
        target: `http://localhost:${process.env.API_PORT || 3001}`,
        rewrite: (p) => p.replace(/^\/ka-api/, "/api"),
      },
    },
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
    // Prevent Vite from triggering HMR when the API server writes to its data
    // files (e.g. ka_shared.json). local-shared-data.ts imports that file as a
    // static module, so without this ignore Vite watches it and every
    // PUT /api/ka/pairs causes an HMR cycle that remounts the page.
    watch: {
      ignored: ["**/api-server/data/**"],
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
  define: {
    // The deployed HTTPS app always uses first-party API rewrites. A
    // development-only URL must not change the pinned build on Vercel.
    ...(process.env.VERCEL === "1" ? { "import.meta.env.VITE_API_BASE_URL": "undefined" } : {}),
    __WORLD_SPRITE_METADATA__: JSON.stringify(process.env.NODE_ENV === "production" ? worldSpriteMetadata() : null),
  },
});
