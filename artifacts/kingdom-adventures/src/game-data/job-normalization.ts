export type JobBattleType = "combat" | "non-combat";

const jobDataRanks = ["F", "E", "D", "C", "B", "A", "S"] as const;
export type JobDataRank = (typeof jobDataRanks)[number];

export function getJobDataRank(value: string | undefined): JobDataRank | undefined {
  const code = value?.trim() ?? "";
  return /^[0-6]$/.test(code) ? jobDataRanks[Number(code)] : undefined;
}

export function normJob(name: string) {
  return name.trim().toLowerCase();
}

export function getDisplayJobRanks<T>(name: string, ranks: Record<string, T>): Record<string, T> {
  if (normJob(name) !== "scholar" || !Object.hasOwn(ranks, "D")) return ranks;
  const { D: legacyScholarRank, ...otherRanks } = ranks;
  return { ...otherRanks, F: otherRanks.F ?? legacyScholarRank };
}

export function pairKey(a: string, b: string) {
  return [normJob(a), normJob(b)].sort().join("|");
}

export function typeFromJobCategory(category: string | undefined, fallback?: JobBattleType): JobBattleType | undefined {
  const group = normalizeJobCategory(category);
  if (group) return group === "fighter" ? "combat" : "non-combat";
  return fallback;
}

export function normalizeJobCategory(category: string | undefined) {
  const normalized = category?.trim().toLowerCase();
  if (normalized === "fighter" || normalized === "1") return "fighter";
  if (normalized === "trader" || normalized === "2") return "trader";
  if (normalized === "worker" || normalized === "0") return "worker";
  return undefined;
}

export function battleTypeLabel(type: JobBattleType | "all" | undefined) {
  if (type === "all") return "All";
  return type === "combat" ? "Battle-Type" : "Non Battle-Type";
}
