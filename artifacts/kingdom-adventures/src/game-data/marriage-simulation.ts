import { canInheritParentJob } from "./job-marriage";
import { getDisplayJobRanks } from "./job-normalization";
import { getMarriagePair, getPossibleMarriageChildren, type ProfileJob, type SharedJobProfileData } from "./job-profile";

const SIM_RANKS = ["F", "D", "C", "B", "A", "S"] as const;
export type SimRank = typeof SIM_RANKS[number];
export type SimStatSource = "child" | "father" | "mother";

export const SAME_RANK_BONUS: Record<SimRank, number> = { F: 0, D: 1, C: 2, B: 3, A: 4, S: 5 };
const SIM_RANK_VALUE: Record<SimRank, number> = { F: 0, D: 1, C: 2, B: 3, A: 4, S: 5 };
const SIM_VALUE_RANK: Record<number, SimRank> = { 1: "D", 2: "C", 3: "B", 4: "A", 5: "S" };
export const MAX_SIM_STAT_LEVEL = 999;
const SIM_LEVELS_PER_AWAKENING = 30;

export function getSimRanks(jobName: string, jobs: Record<string, Pick<ProfileJob, "ranks">>) {
  const ranks = getDisplayJobRanks(jobName, jobs[jobName]?.ranks ?? {});
  const available = SIM_RANKS.filter((rank) => Object.hasOwn(ranks, rank));
  return available.length ? available : SIM_RANKS.filter((rank) => rank !== "F");
}

export const AFFINITY_NUM_TO_LETTER: Record<number, string> = {
  100: "A", 95: "B", 90: "B", 80: "C", 75: "D", 70: "D", 65: "E", 60: "E",
};

function calcChildRank(fatherRank: SimRank, motherRank: SimRank): SimRank {
  // The F row and column of the marriage simulation sheet both resolve to F.
  if (fatherRank === "F" || motherRank === "F") return "F";
  const averageRank = Math.round((SIM_RANK_VALUE[fatherRank] + SIM_RANK_VALUE[motherRank]) / 2);
  const sameRankBonus = fatherRank === motherRank ? 1 : 0;
  return SIM_VALUE_RANK[Math.min(5, averageRank + sameRankBonus)];
}

const SIM_STATS: Array<{ key: string; label: string }> = [
  { key: "HP",           label: "HP"    },
  { key: "MP",           label: "MP"    },
  { key: "Vigor",        label: "Vigor" },
  { key: "Attack",       label: "ATK"   },
  { key: "Defence",      label: "DEF"   },
  { key: "Speed",        label: "SPD"   },
  { key: "Luck",         label: "LCK"   },
  { key: "Intelligence", label: "INT"   },
  { key: "Dexterity",    label: "DEX"   },
  { key: "Gather",       label: "CONS"  },
  { key: "Move",         label: "MOVE"  },
  { key: "Heart",        label: "Heart" },
];

export interface SimResult {
  childJob: string;
  statSourceJob: string;
  childRank: SimRank;
  affinityLetter: string;
  affinityNum: number;
  childAwakening: number;
  maxLevelAwakenings: AwakeningRequirement | null;
  parentAwakeningsForMaxLevel: number | null;
  missingParentAwakenings: number | null;
  childStats: SimStat[];
}

export type SimStat = {
  key: string;
  label: string;
  base: number | null;
  inc: number | null;
  baseMaxLevel: number | null;
  maxLevel: number | null;
  maxValue: number | null;
};

export function buildSimStats(
  jobName: string,
  rank: SimRank,
  awakening: number,
  jobs: Record<string, Pick<ProfileJob, "ranks">>
): SimStat[] {
  const rankData = getDisplayJobRanks(jobName, jobs[jobName]?.ranks ?? {})[rank];

  return SIM_STATS.map(({ key, label }) => {
    const stat = rankData?.stats?.[key];
    if (!stat) return { key, label, base: null, inc: null, baseMaxLevel: null, maxLevel: null, maxValue: null };
    const baseMaxLevel = stat.maxLevel ?? null;
    const maxLevel = baseMaxLevel !== null ? Math.min(MAX_SIM_STAT_LEVEL, baseMaxLevel + SIM_LEVELS_PER_AWAKENING * awakening) : null;
    const maxValue = maxLevel !== null ? stat.base + stat.inc * (maxLevel - 1) : null;
    return { key, label, base: stat.base, inc: stat.inc, baseMaxLevel, maxLevel, maxValue };
  });
}

export interface AwakeningRequirement {
  childTarget: number;
  parents: number;
  bonus: number;
  requiredBeforeAffinity: number;
}

function getSameRankBonus(first: SimRank, second: SimRank) {
  return first === second ? SAME_RANK_BONUS[first] : 0;
}

export function getAwakeningRequirement(childTarget: number, affinity: number, first: SimRank, second: SimRank): AwakeningRequirement {
  const bonus = getSameRankBonus(first, second);
  const requiredBeforeAffinity = Math.ceil((100 * childTarget) / affinity);
  return { childTarget, parents: Math.max(0, requiredBeforeAffinity - bonus), bonus, requiredBeforeAffinity };
}

export function calcSim(
  fatherJob: string, motherJob: string,
  fatherRank: SimRank, motherRank: SimRank,
  fatherAwk: number, motherAwk: number,
  pairs: NonNullable<SharedJobProfileData["pairs"]>,
  jobs: Record<string, Pick<ProfileJob, "ranks">>,
  statSource: SimStatSource = "child",
): SimResult | { error: string } {
  const pair = getMarriagePair({ pairs }, fatherJob, motherJob);
  if (!pair) return { error: "This pair has no compatible marriage data." };

  const childJobName = getPossibleMarriageChildren(
    { pairs },
    fatherJob,
    motherJob,
    { includeParentInheritance: false },
  )[0] ?? null;
  if (!childJobName) return { error: "No child job found for this pair." };

  const childRank = calcChildRank(fatherRank, motherRank);

  const affinityNum = pair.affinityNum;
  if (!affinityNum) return { error: "Affinity number missing — re-run the migration script." };
  const affinityLetter = AFFINITY_NUM_TO_LETTER[affinityNum] ?? pair.affinity ?? "?";

  const sameRankBonus = getSameRankBonus(fatherRank, motherRank);
  const parentAwakenings = fatherAwk + motherAwk;
  const childAwakening = Math.floor((affinityNum * (parentAwakenings + sameRankBonus)) / 100);
  const parentJob = statSource === "father" ? fatherJob : statSource === "mother" ? motherJob : null;
  const statSourceJob = parentJob && canInheritParentJob(parentJob) ? parentJob : childJobName;
  const childStats = buildSimStats(statSourceJob, childRank, childAwakening, jobs);
  // The lowest starting cap determines when all stats for the selected job can reach 999.
  const lowestBaseCap = Math.min(...childStats.map((stat) => stat.baseMaxLevel ?? NaN));
  const childAwakeningsForMaxLevel = Math.max(0, Math.ceil((MAX_SIM_STAT_LEVEL - lowestBaseCap) / SIM_LEVELS_PER_AWAKENING));
  const maxLevelAwakenings = Number.isFinite(childAwakeningsForMaxLevel)
    ? getAwakeningRequirement(childAwakeningsForMaxLevel, affinityNum, fatherRank, motherRank)
    : null;
  const parentAwakeningsForMaxLevel = maxLevelAwakenings?.parents ?? null;

  return {
    childJob: childJobName,
    statSourceJob,
    childRank,
    affinityLetter,
    affinityNum,
    childAwakening,
    maxLevelAwakenings,
    parentAwakeningsForMaxLevel,
    missingParentAwakenings: parentAwakeningsForMaxLevel === null
      ? null
      : Math.max(0, parentAwakeningsForMaxLevel - parentAwakenings),
    childStats,
  };
}
