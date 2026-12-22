import skillJobAdmission from "./skill-job-admission.json";

export type SkillValue = "can" | "cannot";
export type SkillAccessKey = "attack" | "attackMagic" | "recovery";
export type SkillAccessMap = Partial<Record<SkillAccessKey, SkillValue>> & { casting?: SkillValue };

export type JobSkillAccessLike = {
  skillAccess?: SkillAccessMap;
};

export const JOB_GROUP_FLAG_ATTACK_MAGIC = 0x1;
export const JOB_GROUP_FLAG_RECOVERY_MAGIC = 0x2;
export const JOB_GROUP_FLAG_ATTACK = 0x4;

/** Native job-group flags apply to every rank of the job. */
export const JOB_GROUP_MASK_BY_JOB: Readonly<Record<string, number>> = skillJobAdmission.jobGroupMaskByJob;
export const JOB_GROUP_INDEX_BY_JOB: Readonly<Record<string, number>> = skillJobAdmission.jobGroupIndexByJob;

export function jobGroupMaskForJob(jobName: string): number | null {
  return JOB_GROUP_MASK_BY_JOB[jobName] ?? null;
}

export function getJobGroupSkillAccess(jobName: string): Record<SkillAccessKey, SkillValue> | null {
  const mask = jobGroupMaskForJob(jobName);
  if (mask === null) return null;
  return {
    attack: (mask & JOB_GROUP_FLAG_ATTACK) !== 0 ? "can" : "cannot",
    attackMagic: (mask & JOB_GROUP_FLAG_ATTACK_MAGIC) !== 0 ? "can" : "cannot",
    recovery: (mask & JOB_GROUP_FLAG_RECOVERY_MAGIC) !== 0 ? "can" : "cannot",
  };
}

export const SKILL_ACCESS_LABELS: Record<SkillAccessKey, string> = {
  attack: "Attack",
  attackMagic: "Attack magic",
  recovery: "Recovery magic",
};

export const SHEET_SKILL_ACCESS_FALLBACKS: Record<string, SkillAccessMap> = {
  Artist: { attack: "cannot", attackMagic: "cannot", recovery: "cannot" },
  "Beast Tamer": { attack: "can", attackMagic: "can", recovery: "can" },
  Carpenter: { attack: "cannot", attackMagic: "cannot", recovery: "cannot" },
  Cook: { recovery: "can" },
  Doctor: { recovery: "can" },
  Entertainer: { attack: "cannot", attackMagic: "cannot", recovery: "cannot" },
  Farmer: { recovery: "can" },
  Monk: { recovery: "can" },
  Researcher: { recovery: "can" },
  Merchant: { attackMagic: "can", recovery: "can" },
  Artisan: { attack: "can" },
  Blacksmith: { attack: "can" },
  Mover: { attack: "can" },
  Porter: { attack: "can" },
  Rancher: { attack: "can" },
  Mage: { attackMagic: "can", recovery: "can" },
  Wizard: { attackMagic: "can", recovery: "can" },
  Archer: { attack: "can" },
  Guard: { attack: "can" },
  Gunner: { attack: "can" },
  Knight: { attack: "can" },
  Paladin: { attack: "can" },
  Pirate: { attack: "can" },
  Samurai: { attack: "can" },
  Viking: { attack: "can" },
  Trader: { attack: "cannot", attackMagic: "cannot", recovery: "cannot" },
  Berserker: { attack: "can", recovery: "can" },
  Ninja: { attack: "can", recovery: "can" },
  Champion: { attack: "can", attackMagic: "can", recovery: "can" },
  "Magic Knight": { attack: "can", attackMagic: "can", recovery: "can" },
  Royal: { attack: "can", attackMagic: "can", recovery: "can" },
  "Santa Claus": { attack: "cannot", attackMagic: "can", recovery: "can" },
};

export const RANKED_SKILL_ACCESS_FALLBACKS: Record<string, Partial<Record<string, SkillAccessMap>>> = {
  Monarch: {
    D: { attack: "can", attackMagic: "can", recovery: "can" },
    C: { attack: "cannot", attackMagic: "can", recovery: "can" },
    B: { attack: "cannot", attackMagic: "cannot", recovery: "can" },
    A: { attack: "cannot", attackMagic: "cannot", recovery: "cannot" },
    S: { attack: "can", attackMagic: "cannot", recovery: "cannot" },
  },
};

export function getResolvedSkillAccess(
  jobName: string,
  job: JobSkillAccessLike,
  selectedRank?: string,
): SkillAccessMap {
  // The game defines all three permissions for mapped jobs, including explicit denials.
  const nativeAccess = getJobGroupSkillAccess(jobName);
  if (nativeAccess) return nativeAccess;

  const saved = job.skillAccess ?? {};
  const fallback = SHEET_SKILL_ACCESS_FALLBACKS[jobName] ?? {};
  const rankedFallback = selectedRank ? (RANKED_SKILL_ACCESS_FALLBACKS[jobName]?.[selectedRank] ?? {}) : {};
  return {
    attack: saved.attack ?? rankedFallback.attack ?? fallback.attack,
    attackMagic: saved.attackMagic ?? saved.casting ?? rankedFallback.attackMagic ?? fallback.attackMagic,
    recovery: saved.recovery ?? rankedFallback.recovery ?? fallback.recovery,
  };
}
