import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getJobProfile } from "../../src/game-data/job-profile.ts";
import { getMarriageDiamondCost, getOwnedPairLevel999Estimate } from "../../src/game-data/marriage-diamond-cost.ts";
import { calcSim } from "../../src/game-data/marriage-simulation.ts";

const shared = JSON.parse(readFileSync(new URL("../../../api-server/data/ka_shared.json", import.meta.url), "utf8"));
const samurai = getJobProfile(shared, "Samurai");
assert(samurai);
assert.deepEqual(getOwnedPairLevel999Estimate(samurai.marriage.source, "Samurai", "S", "Ninja"), {
  awakenings: 28, childJob: "Champion", partnerRank: "S", diamonds: 9_400, unavailableReason: undefined,
});
const mixed = getOwnedPairLevel999Estimate(shared, "Samurai", "A", "Ninja");
assert.equal(mixed?.awakenings, 33);
assert.equal(mixed?.diamonds, 11_000);
const even = getOwnedPairLevel999Estimate(shared, "Artisan", "S", "Blacksmith");
assert.equal(even?.awakenings, 30);
assert.equal(even?.diamonds, 10_000);
assert.equal(getOwnedPairLevel999Estimate(shared, "Samurai", "?", "Ninja"), null);
assert.equal(getOwnedPairLevel999Estimate(shared, "Samurai", "S", "Not a job"), null);
assert.equal(getOwnedPairLevel999Estimate({ ...shared, pairs: [] }, "Samurai", "S", "Ninja"), null);
let checked = 0;
for (const pair of shared.pairs) {
  const { jobA, jobB } = pair;
  const summary = getOwnedPairLevel999Estimate(shared, jobA, "S", jobB);
  if (!summary) continue;
  const child = calcSim(jobA, jobB, "S", summary.partnerRank, 0, 0, shared.pairs, shared.jobs);
  assert(!("error" in child));
  assert.equal(summary.awakenings, child.parentAwakeningsForMaxLevel);
  const cost = getMarriageDiamondCost([
    { job: jobA, rank: "S", includePurchase: false }, { job: jobB, rank: summary.partnerRank, includePurchase: false },
  ], summary.awakenings, 0);
  assert.equal(summary.diamonds, "error" in cost ? null : cost.diamondTotal);
  checked += 1;
}
assert(checked > 300, "expected broad coverage of actual marriage pairs");
console.log(`Matched simulator and diamond calculator for ${checked} pairs; known quotes and missing data passed.`);
