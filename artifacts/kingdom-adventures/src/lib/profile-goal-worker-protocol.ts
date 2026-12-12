import { ownedCurrentLevels, type ProfileGoalBuild, type ProfileGoalSearchCharacter, type ProfileGoalSearchInput, type ProfileGoalSearchPage } from "./profile-loadout-goal-planner";
import type { ProfileStrategyMatch } from "./profile-strategy-matches";

type PreparedCharacter = Omit<ProfileGoalSearchCharacter, "input"> & {
  input: Omit<ProfileGoalSearchCharacter["input"], "contribution">;
  curves?: Record<string, Record<string,number>[]>;
  contributions: Record<string, Record<string, number>>;
};
export type ProfileWorkerInput = { characters: PreparedCharacter[]; inventory: ProfileGoalSearchInput["inventory"] };
export type ProfileWorkerMessage =
  | { type: "comparison"; matches: ProfileStrategyMatch[]; completed: number; total: number; complete: boolean }
  | { type: "progress"; progress: ProfileGoalSearchPage }
  | { type: "page"; page: number; builds: ProfileGoalBuild[] }
  | { type: "error"; error: string };

export type ProfileWorkerRequest =
  | { type: "start"; input: ProfileWorkerInput; upgrades: boolean; nearestTargets?: Record<string, number> }
  | { type: "compare"; shortlist?:boolean; exactOnly?:boolean; input: ProfileWorkerInput; upgrades: boolean; targets: import("./profile-strategy-matches").StrategyMatchTarget[]; maxSearchNodes?: number; maximizeStats?: Array<"hp" | "mp" | "def"> }
  | { type: "page"; page: number }
  | { type: "refine" };

/** Functions cannot cross the worker boundary. Cache the existing builder's exact
 * contributions, yielding during preparation so controls remain responsive. */
export async function prepareProfileWorkerInput(
  search: ProfileGoalSearchInput, upgrades: boolean, signal: AbortSignal,
  progress: (completed: number, total: number) => void,
  curveKey?: (character: ProfileGoalSearchCharacter, item: string) => string,
): Promise<ProfileWorkerInput> {
  if (signal.aborted) throw new DOMException("Search cancelled", "AbortError");
  const owned = ownedCurrentLevels(search.inventory);
  const characters: PreparedCharacter[] = [];
  // Share each upgrade curve across equivalent job/skill contexts. The same
  // builder function computes every level, including affinity penalties.
  const cache = new Map<string, Record<string,number>[]>();
  let sliceStart = performance.now();
  for (const character of search.characters) {
    const { contribution, ...input } = character.input;
    const contributions: PreparedCharacter["contributions"] = {};
    const curves: PreparedCharacter["curves"] = upgrades && curveKey ? {} : undefined;
    if (character.available && character.eligible) {
      for (const item of new Set(input.slots.flatMap((slot) => slot.items))) {
        const entry = owned.get(item);
        if (!entry) continue;
        const first = entry.level;
        const last = upgrades && !entry.levelLocked ? Math.max(first, Math.min(99, Math.max(1, Math.floor(input.maxLevel ?? 99)))) : first;
        const key = curves && curveKey?.(character,item);
        if (key && curves) {
          let curve = cache.get(key);
          if (!curve) {
            curve = Array.from({length:last-first+1},(_,i)=>contribution(item,first+i));
            cache.set(key,curve);
          }
          curves[item] = curve;
          // Equipment stats are linear with rounding. Endpoints suffice for
          // the independent min/max bounds used to prefilter research groups.
          contributions[`${item}|${first}`] = curve[0];
          contributions[`${item}|${last}`] = curve[curve.length-1];
          if (performance.now()-sliceStart>=8) {
            progress(characters.length,search.characters.length);
            await new Promise(resolve=>setTimeout(resolve,0));
            sliceStart=performance.now();
          }
          continue;
        }
        for (let level = first; level <= last; level += 1) {
          if (signal.aborted) throw new DOMException("Search cancelled", "AbortError");
          contributions[`${item}|${level}`] = contribution(item, level);
          if (performance.now() - sliceStart >= 8) {
            progress(characters.length, search.characters.length);
            await new Promise((resolve) => setTimeout(resolve, 0));
            sliceStart = performance.now();
          }
        }
      }
    }
    characters.push({ ...character, input, contributions, ...(curves ? {curves} : {}) });
    progress(characters.length, search.characters.length);
  }
  return { characters, inventory: search.inventory };
}

export function restoreProfileWorkerInput(input: ProfileWorkerInput): ProfileGoalSearchInput {
  return { inventory: input.inventory, characters: input.characters.map(({ contributions, ...character }) => ({
    ...character, input: { ...character.input, contribution: (item, level) => {
      const value = contributions[`${item}|${level}`];
      if (!value) throw new Error(`Missing prepared equipment stats: ${item} Lv${level}`);
      return value;
    } },
  })) };
}
