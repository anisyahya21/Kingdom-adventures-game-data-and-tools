import { getBuildingByName } from "@/game-data/buildings";
import { splitBuildingRankNote } from "@/game-data/job-buildings";

export function JobBuildingArt({ name }: { name: string }) {
  const { buildingName } = splitBuildingRankNote(name);
  const building = getBuildingByName(buildingName);
  return building ? <img src={`${import.meta.env.BASE_URL}world-assets/plots/house-${building.id}-S.png`}
    alt={`${buildingName}, full S plot with initial furniture and entrance`}
    width={240} height={180} className="h-44 w-full object-contain [image-rendering:pixelated]" /> : null;
}
