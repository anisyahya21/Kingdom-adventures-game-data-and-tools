import type { FarmingPlannerSettings } from "@/lib/farming-planner";

// The shipped WASM preparation layer has room for 16 automatic uses per fight.
export const MAX_COMPARISON_HERBS = 16;
export function comparisonHerbs(settings?: Pick<FarmingPlannerSettings, "allowConsumables" | "holyHerbLimit">) {
  const limit = settings?.allowConsumables ? settings.holyHerbLimit : 0;
  return Number.isInteger(limit) && limit > 0 ? Math.min(MAX_COMPARISON_HERBS, limit) : 0;
}

export function comparisonWorkers(builds: number, cores: number, memoryGB?: number) {
  const ceiling = memoryGB != null && memoryGB <= 4 ? 2 : 6;
  return Math.min(builds, ceiling, Math.max(1, Math.floor(cores / 3)));
}
