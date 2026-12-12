// Audited against map placements, fixed plot fixtures, research, tutorial
// grants, gacha, surveys and treasure sources. The group 999 reward boxes
// below have no known source. A missing research unlock alone is insufficient.
export const DATA_ONLY_LABEL = "Game data only";
export const DATA_ONLY_NOTE = "We haven’t found a way to obtain this facility in normal play.";

type DataOnlyFacility = {
  id: number;
  name: string;
  researchId?: number;
  explanation: string;
};

export const DATA_ONLY_FACILITIES: readonly DataOnlyFacility[] = [
  {
    id: 41, name: "Canal", researchId: 196, // MapChip 94, box 837
    explanation: "Large Nails and Copper Coins won’t unlock Canal.",
  },
  {
    id: 164, name: "Recovery Outpost", researchId: 233, // MapChip 224, box 939
    explanation: "Strong Rope and Copper Coins won’t unlock Recovery Outpost.",
  },
  {
    id: 176, name: "Gold Exchange", // MapChip 236, box 951
    explanation: "The game files describe a shop for spending Gold Coins, but no map location or unlock is known.",
  },
  {
    id: 242, name: "Flying Carpet", // MapChip 304, box 998
    explanation: "A reward box lists Flying Carpet, but no source for that box is known.",
  },
];

export const dataOnlyFacility = (id: number) => DATA_ONLY_FACILITIES.find(f => f.id === id);
export const dataOnlyReward = (type: string, name: string) =>
  type === "furniture" ? DATA_ONLY_FACILITIES.find(f => f.name === name) : undefined;
