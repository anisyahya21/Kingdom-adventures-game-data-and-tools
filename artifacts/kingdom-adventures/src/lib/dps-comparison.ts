import type { ProfileGoalBuild } from "@/lib/profile-loadout-goal-planner";
import { profileResidentStatItems, type PlayerProfile } from "@/lib/player-profile";
import { battleSetupFromLoadouts, type SharedLoadoutData } from "@/lib/battle-legality";
import { battleSetupToCombatScenario, type CombatScenarioUnit } from "@/lib/battle-setup-adapter";
import { farmingResearchSupportLoadouts } from "@/lib/farming-research-supports";
import { farmingDpsSkills } from "@/lib/farming-planner";
import { STAT_PARAMETER_IDS } from "@/game-data/stat-parameter-ids";
import { axes } from "@/lib/dps-coverage";

export type EquipmentInput = { unit: CombatScenarioUnit; expectedStats: Record<string, number> };
export type Sample = { n: number; sum: number; squares: number; wins: number; unresolved: number; best: number };
export type TrialRequest = { input: EquipmentInput; encounter: number; start: number; end: number; herbs?: number };
export type TrialResponse = { sample?: Sample; error?: string; fatal?: boolean };

export function prepareEquipment(build: ProfileGoalBuild, profile: PlayerProfile, shared: SharedLoadoutData, encounterId: number): EquipmentInput {
  const character = profile.characters.find(c => c.id === build.characterId);
  if (!character) throw Error("Character unavailable");
  const skills = farmingDpsSkills(build.skills);
  if (skills.length > 9) throw Error("Too many skills for this loadout");
  const converted = battleSetupFromLoadouts([{
    name: "Synthetic DPS", jobName: build.jobName ?? character.jobName, rank: build.rank ?? character.rank,
    gender: character.gender, statLevels: { ...character.statLevels }, residentStatItems: profileResidentStatItems(profile),
    skills, skillInvocations: skills.map(() => 0),
    equipment: build.picks.map(({ item, level }) => ({ name: item, level })),
  }, ...farmingResearchSupportLoadouts()], shared, { encounterId, partyMax: 6, tickLimit: 18000 });
  if (!converted.setup || converted.issues.some(x => x.category === "ERROR")) throw Error("Check equipment and skills");
  const unit = battleSetupToCombatScenario(converted.setup).scenario.ownUnits[0];
  if (!unit?.human || axes.some(k => !Number.isInteger(build.stats[k]))) throw Error("Incomplete DPS stats");
  return { unit, expectedStats: Object.fromEntries(axes.map(k => [STAT_PARAMETER_IDS[k], build.stats[k]])) };
}

export function combine(a: Sample | undefined, b: Sample): Sample {
  if (!a) return b;
  return { n: a.n + b.n, sum: a.sum + b.sum, squares: a.squares + b.squares, wins: a.wins + b.wins,
    unresolved: a.unresolved + b.unresolved, best: Math.max(a.best, b.best) };
}

export function mean(s?: Sample) {
  return s && s.n && !s.unresolved ? s.sum / s.n : null;
}

export function standardError(s: Sample) {
  return Math.sqrt(Math.max(0, s.squares - s.sum * s.sum / s.n) / (s.n * (s.n - 1)));
}

type Rank = { sample?: Sample; survey?: number | null; exact?: boolean; risk: boolean; levels: number };
export function compareEquipment(a: Rank, b: Rank, clearGoal = false) {
  // A partial sample cannot inherit a different average or drop unresolved fights.
  const value = (x: Rank) => x.sample ? mean(x.sample) : x.survey ?? null;
  const x = value(a), y = value(b);
  if (x == null || y == null) return Number(x == null) - Number(y == null) || Number(a.risk) - Number(b.risk);
  if (clearGoal && a.sample && b.sample) {
    const wins = b.sample.wins / b.sample.n - a.sample.wins / a.sample.n;
    if (wins) return wins;
  }
  return y - x || Number(!!b.sample) - Number(!!a.sample) || Number(b.exact) - Number(a.exact)
    || (b.sample?.n ?? 0) - (a.sample?.n ?? 0) || Number(a.risk) - Number(b.risk)
    || (b.sample?.wins ?? 0) - (a.sample?.wins ?? 0) || a.levels - b.levels;
}
