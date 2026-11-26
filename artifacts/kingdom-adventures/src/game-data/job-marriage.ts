import { normJob } from "./job-normalization";

export { normJob, pairKey } from "./job-normalization";

export type MarriageRank = "S" | "A" | "B" | "C" | "D";

export const MARRIAGE_RANKS: MarriageRank[] = ["S", "A", "B", "C", "D"];

// JobGroup.csv marks Scholar and Santa Claus as unavailable for parent-job inheritance.
export function canInheritParentJob(name: string) {
  return !["monarch", "scholar", "santa claus"].includes(normJob(name));
}

// Marriage compatibility is static reference data; server and browser copies are never authoritative.
export function completeMarriagePairs<T>(_candidate: T[] | undefined, bundled: T[]): T[] {
  return bundled;
}
