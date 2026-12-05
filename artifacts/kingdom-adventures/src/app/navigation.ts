export type NavLink = { href: string; label: string; external?: boolean };
export type NavSection = { title: string; children: NavLink[] };

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Game Database",
    children: [
      { href: "/jobs", label: "Jobs" },
      { href: "/skills", label: "Skills" },
      { href: "/houses", label: "Houses & Plots" },
      { href: "/facilities", label: "Facilities" },
      { href: "/marriage/compatibility", label: "Marriage Compatibility" },
      { href: "/shops", label: "Shops" },
      { href: "/item-sources", label: "Items" },
      { href: "/equipment-stats", label: "Equipments" },
      { href: "/training-facilities", label: "Training Facilities" },
      { href: "/research", label: "Research" },
      { href: "/monsters", label: "Monster Database" },
      { href: "/monster-pet-stats", label: "Pets" },
      { href: "/world-map-v2", label: "Maps" },
      { href: "/map-rewards", label: "Map Rewards" },
    ],
  },
  {
    title: "Tools",
    children: [
      { href: "/marriage/match-finder", label: "Match Finder" },
      { href: "/marriage/simulator", label: "Marriage Simulator" },
      { href: "/combat", label: "Combat Hub" },
      { href: "/equipment-exchange", label: "Equipment Exchange" },
      { href: "/equipment-leveling-optimizer", label: "Equipment lv Optimizer" },
      { href: "/survey", label: "Survey Calculator" },
      { href: "/eggs", label: "Egg Planner" },
      { href: "/chaos-setup-lab", label: "Chaos Stone Setup" },
      { href: "/world-builder", label: "World Builder" },
    ],
  },
  {
    title: "Events",
    children: [
      { href: "/timed-events", label: "Overview" },
      { href: "/briefing-room", label: "Briefing Room" },
      { href: "/gacha-events", label: "Gacha Events" },
      { href: "/weekly-conquest", label: "Weekly Conquest" },
      { href: "/wario-dungeon", label: "Wairo Dungeon" },
      { href: "/daily-rank-rewards", label: "Daily Rank Rewards" },
      { href: "/kairo-room", label: "Kairo Room" },
      { href: "/job-center", label: "Job Center" },
    ],
  },
  {
    title: "Guides",
    children: [
      { href: "/marriage/guide/", label: "Marriage Guide", external: true },
      { href: "/jobs-marriage", label: "Jobs & Awakening" },
      { href: "/playthrough-guide", label: "Playthrough" },
      { href: "/guides", label: "Guides & Tips" },
    ],
  },
  {
    title: "Community",
    children: [
      { href: "/player-profile", label: "Player Profile" },
      { href: "https://discord.gg/5suHUXQ9p", label: "Kairosoft Community Discord", external: true },
    ],
  },
];
