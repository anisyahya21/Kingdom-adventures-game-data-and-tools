import { FACILITY_GACHA_ROTATION } from "./gacha-rotation";

export type FacilityGachaEvent = {
  id: string;
  title: string;
  poolLabel: string;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
  notes?: string;
};

export const FACILITY_GACHA_EVENTS: FacilityGachaEvent[] = FACILITY_GACHA_ROTATION.map((banner) => ({
  id: banner.reminderId,
  title: "S Facility Event",
  poolLabel: banner.poolLabel,
  startMonth: banner.month,
  startDay: banner.startDay,
  endMonth: banner.month,
  endDay: banner.endDay,
  notes: "Featured pool includes Dragon Stables and nine High Grade Storehouses.",
}));
