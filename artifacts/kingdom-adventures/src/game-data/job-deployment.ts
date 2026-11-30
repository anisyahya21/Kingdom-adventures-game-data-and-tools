import jobCsv from "../../../../data/Sheet csv/KA GameData - Job.csv?raw";
import { parseCsv } from "@/lib/csv";
import { getJobDataRank, type JobDataRank } from "./job-normalization";

export type JobDeploymentCost = { name: string; rank: JobDataRank; extraEnergy: number };

// DispatchAreaSelectSystem.GetCost (0x1536974) returns 0 before reading JobData
// when the Manhattan distance from the Town Hall is at most 10.
export const FREE_DEPLOYMENT_DISTANCE = 10;

// Job.csv has a mislabeled Artist row. The numeric jobRank field owns the rank.
const rows = parseCsv(jobCsv);
const headerIndex = rows.findIndex(row => row.includes("dispatchExtraCost"));
const columns = rows[headerIndex] ?? [];
const nameColumn = columns.indexOf("name");
const rankColumn = columns.indexOf("jobRank");
const extraEnergyColumn = columns.indexOf("dispatchExtraCost");

export const JOB_DEPLOYMENT_COSTS: JobDeploymentCost[] = rows.slice(headerIndex + 1).flatMap(row => {
  const job = row[nameColumn]?.trim().match(/^[FEDCBAS] (?:Grade|Rank) (.+)$/i);
  const rank = getJobDataRank(row[rankColumn]);
  const extraEnergy = row[extraEnergyColumn]?.trim() ?? "";
  if (!job || !rank || !/^\d+$/.test(extraEnergy)) return [];
  return [{ name: job[1], rank, extraEnergy: Number(extraEnergy) }];
});
