import type { Facility } from "./facilities";

export function getTownHallUpgradeCosts(facility: Facility, currentRank: number, resourceDiscount = 0) {
  const discounted = (quantity: number) => Math.max(0, Math.round(quantity * (1 - resourceDiscount)));
  const materialCost = (first: number, last: number) =>
    discounted(Math.round(first + (last - first) * currentRank / 99));
  const scale = Math.max(1, Math.floor((currentRank + 1) / 3));

  return {
    materials: {
      grass: materialCost(facility.upgGrass, facility.maxUpgGrass),
      wood: materialCost(facility.upgWood, facility.maxUpgWood),
      food: materialCost(facility.upgFood, facility.maxUpgFood),
      ore: materialCost(facility.upgOre, facility.maxUpgOre),
      mystic: materialCost(facility.upgMystic, facility.maxUpgMystic),
    },
    items: [
      { name: "Sturdy Board", qty: scale * 3 },
      { name: "Large Nail", qty: scale * 2 },
      { name: "Strong Rope", qty: scale },
    ],
    copperCoin: { name: "Copper Coin", qty: discounted(scale * 3) },
  };
}
