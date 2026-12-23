export { SURVEY_CAPABLE_JOB_BASE_NAMES } from "./job-buildings";

// These SurveyData entries require Rock at level 90–100. The original world
// has no Rock above level 82, including the reachable Rock cave locations.
const UNAVAILABLE_SURVEY_IDS = new Set([25, 42, 67, 99]);

export function isSurveyAvailable(id: number): boolean {
  return !UNAVAILABLE_SURVEY_IDS.has(id);
}
