import type { JobRangeIndex } from "./job-profile";

// Native GetRange uses Manhattan distance < stat; normal SearchAndBattle
// uses distance <= searching stat + 1. These are base footprints.
export const getRangeReach = (value: number, index: JobRangeIndex) => index === 0 ? value + 1 : value - 1;
export const getRangeTileCount = (reach: number) => reach < 0 ? 0 : 1 + 2 * reach * (reach + 1);
