// These facilities have confirmed sources, but the research records have
// neither a reachable rank nor a known FindResearch trigger.
export const UNCONFIRMED_RESEARCH: Readonly<Partial<Record<number, string>>> = {
  231: "Dragon Stables are available from the Area Lv. 4800 chest and surveys.",
  273: "The Crib tutorial gives you a Crib directly.",
};

// Research.txt effect → MapChip.txt name. These two projects use first-tap
// tutorial triggers instead of the placeholder item columns in Research.txt.
export type FacilityTutorial = {
  facilityName: string;
  townRank: number;
  instruction: string;
};

export const FACILITY_TUTORIALS: Readonly<Partial<Record<number, FacilityTutorial>>> = {
  179: { // Tutorial 38 → Footpath → MapChip 33 (distinct from Road)
    facilityName: "Gravel Path",
    townRank: 2,
    instruction: "Complete one research project, then tap the “Carry out Road research” tutorial.",
  },
  197: { // Tutorial 53 → Farm → MapChip 95
    facilityName: "Ranch",
    townRank: 2,
    instruction: "Recruit a Rancher, then tap the “Build a Farmyard” tutorial.",
  },
};
