// Research IDs differ from facility IDs. Rank 999 alone cannot identify
// unused research because tutorials unlock other entries with the same rank.
// Canal (196) checks Rank >= 1000, has no initial flag or FindResearch
// script, and its reward box (837) has no known source.
export const CANAL_RESEARCH_ID = 196;
export const CANAL_AVAILABILITY =
  "Canal exists in the game data, but there’s no confirmed way to unlock it. Large Nails and Copper Coins won’t unlock it.";
