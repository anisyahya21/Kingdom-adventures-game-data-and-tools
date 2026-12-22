import assert from "node:assert/strict";
import { getResolvedSkillAccess, JOB_GROUP_MASK_BY_JOB } from "../src/game-data/job-skills.ts";

// Run with node --import ./tools/battle-setup-check/register.mjs tools/job-skill-access-check.mjs
assert.deepEqual(getResolvedSkillAccess("Berserker", {}, "S"), {
  attack: "can", attackMagic: "cannot", recovery: "can",
});
assert.deepEqual(getResolvedSkillAccess("Wizard", {}, "S"), {
  attack: "cannot", attackMagic: "can", recovery: "can",
});

const stale = { skillAccess: { attack: "can", casting: "can", recovery: "cannot" } };
for (const [name, mask] of Object.entries(JOB_GROUP_MASK_BY_JOB)) {
  for (const rank of ["F", "D", "C", "B", "A", "S"]) {
    const access = getResolvedSkillAccess(name, stale, rank);
    assert.deepEqual(access, {
      attack: mask & 4 ? "can" : "cannot",
      attackMagic: mask & 1 ? "can" : "cannot",
      recovery: mask & 2 ? "can" : "cannot",
    }, name + " " + rank);
  }
}

// Jobs without a native rule can still use legacy data or remain unknown.
assert.equal(getResolvedSkillAccess("Unmapped", stale).attackMagic, "can");
assert.equal(getResolvedSkillAccess("Unmapped", {}).attack, undefined);
console.log("Skill access passed for", Object.keys(JOB_GROUP_MASK_BY_JOB).length, "jobs across six rank inputs.");
