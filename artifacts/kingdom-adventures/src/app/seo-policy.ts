import catalog from "./search-route-catalog.json";

/** Exact aliases only. Query strings and fragments remain functional. */
export const ROUTE_ALIASES: Record<string, string> = {
  "/match-finder": "/marriage/compatibility",
  "/monster-spawns": "/monsters",
  "/monster-spawn": "/monsters",
  "/monster-loot": "/monsters",
  "/skill": "/skills",
  "/equipment-level-optimizer": "/equipment-leveling-optimizer",
  "/survey-planner": "/survey",
  "/items-reference": "/item-sources",
  "/loadout": "/combat",
  "/multi-box-tutorial.html": "/combat/multi-box/tutorial",
};

// The edge and the client use the same mapping for old bookmarks.
export const LEGACY_TOOL_TABS = [
  { source: "/match-finder", tab: "finder", destination: "/marriage/match-finder" },
  { source: "/match-finder", tab: "simulator", destination: "/marriage/simulator" },
  { source: "/houses", tab: "facilities", destination: "/facilities" },
];

export function legacyToolDestination(path: string, search: string, hash: string) {
  if (path === "/multi-box-tutorial.html") {
    return ROUTE_ALIASES[path] + (search ? "?" + search : "") + hash;
  }
  const params = new URLSearchParams(search);
  const tab = params.get("tab");
  const rule = LEGACY_TOOL_TABS.find(rule =>
    rule.tab === tab && (rule.source === path || rule.destination === path));
  const compatibility = ROUTE_ALIASES["/match-finder"];
  const oldMarriagePage = path === "/match-finder" || (path === compatibility && tab !== null);
  if (!rule && !oldMarriagePage) return null;

  params.delete("tab");
  if (oldMarriagePage && tab === "data") params.set("view", "interactive");
  const query = params.toString();
  return (rule?.destination ?? compatibility) + (query ? `?${query}` : "") + hash;
}

const knownPaths = new Set<string>(catalog.paths);
const excluded = new Set([
  "/admin", "/icon-library", "/add-guide",
  "/runtime-world-render-test",
  "/combat/replay", "/player-profile", "/combat/multi-box/favorites",
]);

export function canonicalPath(pathname: string) {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  return ROUTE_ALIASES[path] ?? path;
}

export function isKnownPage(pathname: string) {
  let path = canonicalPath(pathname);
  try { path = decodeURIComponent(path); } catch { return false; }
  // Community guides are published at runtime; the guide page checks existence.
  return knownPaths.has(path) || /^\/guides\/[^/]+$/.test(path);
}

export function isIndexablePage(pathname: string) {
  const path = canonicalPath(pathname);
  return isKnownPage(path) && !excluded.has(path);
}
