import { JOB_CENTER_DRAFTS } from "../lib/en-event-drafts";

// Starting stock and copper fees are the regular rotation entries in KA GameData - Job.csv.
// Diamond prices, restock size and awakening points are documented at https://asotetu.work/kingdam-job/.
export const JOB_CENTER_RESTOCK_SIZE = 3;
export const JOB_CENTER_DIAMOND_DISCOUNT_PER_GUIDE = 2;
export const JOB_CENTER_OFFERS = [
  { rank: "D", diamondsPerCopy: 100, startingStock: 20, copperPerRestock: 10_000, awakeningPointsPerCopy: 30 },
  { rank: "C", diamondsPerCopy: 500, startingStock: 15, copperPerRestock: 8_000, awakeningPointsPerCopy: 50 },
  { rank: "B", diamondsPerCopy: 1_000, startingStock: 10, copperPerRestock: 6_000, awakeningPointsPerCopy: 70 },
  { rank: "A", diamondsPerCopy: 2_000, startingStock: 3, copperPerRestock: 4_000, awakeningPointsPerCopy: 90 },
] as const;

const jobCenterJobs = new Set(JOB_CENTER_DRAFTS.flatMap((day) => day.professions));

export function getJobCenterOffer(jobName: string, rank: string) {
  return jobCenterJobs.has(jobName) ? JOB_CENTER_OFFERS.find((offer) => offer.rank === rank) : undefined;
}

export function jobCenterDiamondPrice(basePrice: number, diamondGuideCount: number) {
  return (basePrice * (100 - diamondGuideCount * JOB_CENTER_DIAMOND_DISCOUNT_PER_GUIDE)) / 100;
}
