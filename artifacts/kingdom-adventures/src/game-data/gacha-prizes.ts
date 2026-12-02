import raw from "./native-gacha-prizes.json";
import { activeGachaWindow, type CalendarDate, type GachaCategory } from "./gacha-rotation";

export type PrizeCategory = Exclude<GachaCategory, "friends">;
export const PRIZE_CATEGORIES = ["jobs", "equipment", "facilities", "items"] as const;
export const GACHA_RANKS = ["S", "A", "B", "C", "D"] as const;
export type GachaRank = typeof GACHA_RANKS[number];
export type GachaPrize = {
  id: number;
  name: string;
  rank: GachaRank;
  quantity: number;
  artwork?: string;
};
type PrizeProfile = {
  ranks: Partial<Record<GachaRank, number>>;
  odds: readonly [id: number, chance: number][];
};
type PrizeData = {
  prizes: Record<number, GachaPrize>;
  profiles: readonly PrizeProfile[];
  banners: readonly [regular: number, friend: number][];
};
const prizeData = raw as unknown as Record<PrizeCategory, PrizeData>;

export const GACHA_SINGLE_DIAMONDS: Record<PrizeCategory, number> = {
  jobs: 400,
  equipment: 150,
  facilities: 50,
  items: 10,
};

export const FRIEND_CATEGORY_CHANCE = 0.25;

export function gachaPrize(category: PrizeCategory, id: number) {
  return prizeData[category].prizes[id];
}

export function gachaPool(category: PrizeCategory, banner = 0, friend = false) {
  const data = prizeData[category];
  return data.profiles[data.banners[banner][friend ? 1 : 0]];
}

export function friendPool(category: PrizeCategory, date: CalendarDate) {
  const banner = category === "items" ? 0 : activeGachaWindow(category, date)?.banner.id ?? 0;
  return gachaPool(category, banner, true);
}

export function gachaPrizeName(prize: GachaPrize) {
  return prize.name.replace(/^([DCBAS])(?:\/| (?:Rank|Grade)) /, "");
}

export function diamondDrawPrice(base: number, guideCount: number, discountPerGuide: number) {
  return Math.max(1, Math.floor(base * (100 - guideCount * discountPerGuide) / 100));
}
