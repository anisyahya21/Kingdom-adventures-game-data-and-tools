import { JOB_CENTER_OFFERS, JOB_CENTER_RESTOCK_SIZE, getJobCenterOffer, jobCenterDiamondPrice } from "./job-center";
import { AFFINITY_NUM_TO_LETTER, calcSim, getAwakeningRequirement, type SimRank } from "./marriage-simulation";
import { getDisplayJobRanks } from "./job-normalization";
import type { SharedJobProfileData } from "./job-profile";

export const MARRIAGE_COST_RANKS = ["A", "S"] as const;
export type CostRank = typeof MARRIAGE_COST_RANKS[number];

export type CostParent = {
  job: string;
  rank: CostRank;
  includePurchase: boolean;
};

type MarriageCostInput = Omit<CostParent, "rank"> & { rank: SimRank };

const D_RANK_OFFER = JOB_CENTER_OFFERS[0];
const A_RANK_OFFER = JOB_CENTER_OFFERS[3];
const POINTS_PER_AWAKENING = 100;
export const QUICK_REFERENCE_CHILD_AWAKENINGS = 33;

function dCopiesNeeded(awakenings: number) {
  return Math.ceil((awakenings * POINTS_PER_AWAKENING) / D_RANK_OFFER.awakeningPointsPerCopy);
}

function copperForRestocks(copies: number) {
  const copiesBeyondStock = Math.max(0, copies - D_RANK_OFFER.startingStock);
  return Math.ceil(copiesBeyondStock / JOB_CENTER_RESTOCK_SIZE) * D_RANK_OFFER.copperPerRestock;
}

function getAwakeningPurchasePlan(targetAwakenings: number, sameJob: boolean, canBuyFeed = [true, true]) {
  let best: {
    added: [number, number];
    copies: [number, number];
    totalCopies: number;
    copper: number;
    levelGap: number;
  } | null = null;

  for (let first = 0; first <= targetAwakenings; first += 1) {
    const second = targetAwakenings - first;
    const firstCopies = dCopiesNeeded(first);
    const secondCopies = dCopiesNeeded(second);
    if ((firstCopies > 0 && !canBuyFeed[0]) || (secondCopies > 0 && !canBuyFeed[1])) continue;

    const totalCopies = firstCopies + secondCopies;
    const copper = sameJob
      ? copperForRestocks(totalCopies)
      : copperForRestocks(firstCopies) + copperForRestocks(secondCopies);
    const levelGap = Math.abs(first - second);
    if (!best || totalCopies < best.totalCopies ||
      (totalCopies === best.totalCopies && (copper < best.copper || (copper === best.copper && levelGap < best.levelGap)))) {
      best = { added: [first, second], copies: [firstCopies, secondCopies], totalCopies, copper, levelGap };
    }
  }
  return best;
}

export function getMarriageDiamondCost(
  parents: [MarriageCostInput, MarriageCostInput],
  targetAwakenings: number,
  diamondGuideCount: number,
) {
  const offers = parents.map(({ job, rank }) => getJobCenterOffer(job, rank));
  if (parents.some((parent, index) => parent.includePurchase && !offers[index])) {
    return { error: "A selected parent cannot be bought from the Job Center at that rank." };
  }

  const sameJob = parents[0].job === parents[1].job;
  const canBuyFeed = parents.map((parent) => Boolean(getJobCenterOffer(parent.job, D_RANK_OFFER.rank)));
  const plan = getAwakeningPurchasePlan(targetAwakenings, sameJob, canBuyFeed);
  if (!plan) return { error: "This pair needs awakening materials that the Job Center does not sell." };

  const { added, copies, copper } = plan;
  const copyPrice = jobCenterDiamondPrice(D_RANK_OFFER.diamondsPerCopy, diamondGuideCount);
  const parentCosts = parents.map((parent, index) => ({
    job: parent.job,
    rank: parent.rank,
    addedAwakenings: added[index],
    copies: copies[index],
    purchaseDiamonds: parent.includePurchase ? jobCenterDiamondPrice(offers[index]?.diamondsPerCopy ?? 0, diamondGuideCount) : 0,
    awakeningDiamonds: copies[index] * copyPrice,
  }));
  return {
    parentCosts,
    copper,
    diamondTotal: parentCosts.reduce((total, parent) => total + parent.purchaseDiamonds + parent.awakeningDiamonds, 0),
  };
}

export function getOwnedPairLevel999Estimate(
  shared: SharedJobProfileData,
  job: string,
  rank: string,
  partner: string,
) {
  const { jobs = {}, pairs = [] } = shared;
  const ranked: SimRank[] = ["S", "A", "B", "C", "D", "F"];
  const ownRank = ranked.find((value) => value === rank && Object.hasOwn(getDisplayJobRanks(job, jobs[job]?.ranks ?? {}), value));
  const partnerRanks = getDisplayJobRanks(partner, jobs[partner]?.ranks ?? {});
  const partnerRank = ranked.find((value) => Object.hasOwn(partnerRanks, value));
  if (!ownRank || !partnerRank) return null;

  const simulation = calcSim(job, partner, ownRank, partnerRank, 0, 0, pairs, jobs);
  if ("error" in simulation || simulation.parentAwakeningsForMaxLevel === null) return null;
  const awakenings = simulation.parentAwakeningsForMaxLevel;
  const cost = getMarriageDiamondCost([
    { job, rank: ownRank, includePurchase: false },
    { job: partner, rank: partnerRank, includePurchase: false },
  ], awakenings, 0);
  return {
    awakenings,
    childJob: simulation.childJob,
    partnerRank,
    diamonds: "error" in cost ? null : cost.diamondTotal,
    unavailableReason: "error" in cost ? cost.error : undefined,
  };
}

function getQuickPlan(affinity: number, first: CostRank, second: CostRank) {
  const awakenings = getAwakeningRequirement(QUICK_REFERENCE_CHILD_AWAKENINGS, affinity, first, second);
  const plan = getAwakeningPurchasePlan(awakenings.parents, false);
  if (!plan) throw new Error("No D-rank purchase plan for marriage quick reference");
  return { awakenings, copies: plan.totalCopies, differentJobCopper: plan.copper, sameJobCopper: copperForRestocks(plan.totalCopies) };
}

const quickPlans = Object.keys(AFFINITY_NUM_TO_LETTER).map(Number).sort((a, b) => b - a).map((affinity) => ({
  affinity,
  letter: AFFINITY_NUM_TO_LETTER[affinity],
  aPair: getQuickPlan(affinity, "A", "A"),
  sPair: getQuickPlan(affinity, "S", "S"),
  mixedPair: getQuickPlan(affinity, "S", "A"),
}));

export function getMarriageQuickCosts(diamondGuideCount: number) {
  const copyPrice = jobCenterDiamondPrice(D_RANK_OFFER.diamondsPerCopy, diamondGuideCount);
  const aParentPrice = jobCenterDiamondPrice(A_RANK_OFFER.diamondsPerCopy, diamondGuideCount);
  const price = (plan: ReturnType<typeof getQuickPlan>, aParentsBought = 0) => ({
    ...plan,
    diamonds: plan.copies * copyPrice + aParentsBought * aParentPrice,
  });

  const rows = quickPlans.map(({ affinity, letter, aPair, sPair, mixedPair }) => {
    const compatibility = { affinity, letter };
    return {
      owned: { ...compatibility, costs: [price(aPair), price(sPair)] },
      purchased: { ...compatibility, costs: [price(aPair, 1), price(aPair, 2)] },
      mixed: { ...compatibility, costs: [price(mixedPair), price(mixedPair, 1)] },
    };
  });
  return {
    ownedRows: rows.map((row) => row.owned),
    purchaseRows: rows.map((row) => row.purchased),
    mixedRows: rows.map((row) => row.mixed),
  };
}
