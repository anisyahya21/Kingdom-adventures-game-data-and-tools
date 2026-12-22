import fallbackSharedData from "../../../api-server/data/ka_shared.json";
import { readBrowserCache, writeBrowserCache } from "@/lib/browser-cache";
import { completeMarriagePairs } from "@/game-data/job-marriage";

export const localSharedData = fallbackSharedData as Record<string, unknown>;

/** Restore packaged icon values before the existing full-map edit endpoint is called. */
export async function equipmentIconsForWrite(icons: Record<string, string>): Promise<Record<string, string>> {
  const packaged = localSharedData.equipIcons as Record<string, string>;
  const packagedKeys = Object.keys(icons).filter(
    (key) => icons[key].startsWith("/static-v/shared-equipment-icons/") && icons[key] === packaged[key],
  );
  if (packagedKeys.length === 0) return icons;

  const original = JSON.parse((await import("../../../api-server/data/ka_shared.json?raw")).default)
    .equipIcons as Record<string, string>;
  const restored = { ...icons };
  for (const key of packagedKeys) {
    if (!original[key]) throw new Error("Missing packaged equipment icon: " + key);
    restored[key] = original[key];
  }
  return restored;
}

function mergeSharedData<T>(base: unknown, overlay: unknown): T {
  const baseRecord = typeof base === "object" && base !== null ? base as Record<string, unknown> : {};
  const overlayRecord = typeof overlay === "object" && overlay !== null ? overlay as Record<string, unknown> : {};
  return {
    ...baseRecord,
    ...overlayRecord,
    jobs: baseRecord.jobs ?? overlayRecord.jobs,
    pairs: completeMarriagePairs(
      overlayRecord.pairs as unknown[] | undefined,
      (baseRecord.pairs ?? []) as unknown[],
    ),
    equipIcons: {
      ...(baseRecord.equipIcons as Record<string, string> | undefined),
      ...(overlayRecord.equipIcons as Record<string, string> | undefined),
    },
    statIcons: {
      ...(baseRecord.statIcons as Record<string, string> | undefined),
      ...(overlayRecord.statIcons as Record<string, string> | undefined),
    },
  } as T;
}

/** The release owns game reference data. Only explicit edits/workspace state use the API. */
export async function loadSharedReferenceData<T>(): Promise<T> {
  return mergeSharedData<T>(structuredClone(localSharedData), {});
}

export async function fetchSharedWithFallback<T>(url: string): Promise<T> {
  const cacheKey = url.includes("scope=workspace") ? "player-workspace" : "shared-data";
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Shared API returned ${res.status}`);
    const payload = await res.json();
    const overlay = url.includes("scope=workspace") ? {
      loadouts: payload.loadouts,
      loadoutsUpdatedAt: payload.loadoutsUpdatedAt,
      loadoutBoxSetups: payload.loadoutBoxSetups,
      loadoutBoxSetupsUpdatedAt: payload.loadoutBoxSetupsUpdatedAt,
    } : payload;
    const data = mergeSharedData<T>(localSharedData, overlay);
    writeBrowserCache(cacheKey, url.includes("scope=workspace") ? overlay : data);
    return data;
  } catch {
    const local = JSON.parse(JSON.stringify(localSharedData));
    const cached = readBrowserCache<unknown>(cacheKey);
    return cached ? mergeSharedData<T>(local, cached) : local as T;
  }
}
