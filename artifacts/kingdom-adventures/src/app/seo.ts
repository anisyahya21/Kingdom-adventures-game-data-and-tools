import { SHOP_RECORDS } from "@/lib/shop-utils";
import { canonicalPath, isKnownPage } from "./seo-policy";
import shareImages from "./share-images.json";

export const SITE_URL = "https://kingdom-adventures-community-tools.vercel.app";
export const SITE_NAME = "Kingdom Adventurers Community Tools";
export function getShareImageUrl(pathname: string) {
  const route = canonicalPath(pathname);
  const images: Record<string, string> = shareImages;
  const parent = Object.keys(images).filter(path => path !== "/" && route.startsWith(path + "/")).sort((a, b) => b.length - a.length)[0];
  return SITE_URL + (images[route] ?? images[parent] ?? images["/"]);
}
export function getDocumentTitle(title: string) {
  return title.includes("Kingdom Adventurers") ? title : `${title} | ${SITE_NAME}`;
}
export const DEFAULT_DESCRIPTION =
  "Kingdom Adventurers tools, databases, guides, job stats, equipment exchange, shops, monsters, pets, events, maps, and calculators for planning stronger towns.";

type SeoMeta = {
  title: string;
  description: string;
  canonicalPath: string;
};

const ROUTE_SEO: Record<string, Omit<SeoMeta, "canonicalPath">> = {
  "/": {
    title: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
  },
  "/miscellaneous": {
    title: "Miscellaneous Kingdom Adventurers Tools",
    description: "Find item sources, map rewards and Valuables, plan your town, and check town rank requirements.",
  },
  "/valuables": {
    title: "Kingdom Adventurers Valuables & Treasure Room",
    description: "Look up numbered Valuables, permanent effects, trophy costs, Treasure Room requirements, area chest rewards, and Arena milestones.",
  },
  "/jobs": {
    title: "Kingdom Adventurers Job Database",
    description: "Compare Kingdom Adventurers jobs by stats, battle type, skills, ranges, and weapon or shield access.",
  },
  "/jobs-marriage": {
    title: "Kingdom Adventurers Jobs, Ranks & Awakening Guide",
    description: "Understand Kingdom Adventurers job types, ranks, skill slots, level caps and awakening. Open the job database or marriage calculator to plan residents.",
  },
  "/marriage-diamond-cost": {
    title: "Kingdom Adventurers Marriage Diamond Cost",
    description: "Calculate the Job Center diamond and copper costs to buy and awaken parents for a level 999 child.",
  },
  "/marriage/guide": {
    title: "Marriage Guide",
    description: "How to marry residents, what children inherit, and how to plan a Lv 999 child in Kingdom Adventurers.",
  },
  "/marriage/compatibility": {
    title: "Kingdom Adventurers Marriage Compatibility",
    description: "Look up parent job pairs, their affinity grades and possible child jobs in the marriage compatibility table.",
  },
  "/marriage/match-finder": {
    title: "Kingdom Adventurers Match Finder",
    description: "Enter your town’s residents, choose the child jobs you want and find compatible marriage pairs.",
  },
  "/marriage/simulator": {
    title: "Kingdom Adventurers Marriage Simulator",
    description: "Choose two parents to calculate possible child jobs, stats, awakening and maximum level.",
  },
  "/equipment": {
    title: "Kingdom Adventurers Equipment Stats and Exchange",
    description: "Search Kingdom Adventurers equipment stats, exchange values, shop data, and upgrade planning tools.",
  },
  "/equipment-stats": {
    title: "Kingdom Adventurers Equipment Stats",
    description: "Look up Kingdom Adventurers weapons, armor, accessories, stats, ranks, and equipment details.",
  },
  "/equipment-exchange": {
    title: "Kingdom Adventurers Equipment Exchange",
    description: "Calculate Kingdom Adventurers equipment exchange values and plan efficient item trades.",
  },
  "/equipment-leveling-optimizer": {
    title: "Kingdom Adventurers Equipment Leveling Optimizer",
    description: "Optimize Kingdom Adventurers equipment leveling plans with EXP, copper cost, sacrifice routes, cap stages, and upgrade calculations.",
  },
  "/skills": {
    title: "Kingdom Adventurers Skills Database",
    description: "Search Kingdom Adventurers skills, effects, compatibility, and planning data for jobs and units.",
  },
  "/combat": { title: "Combat Hub", description: "Build characters, plan multi-box farming teams, and explore combat formulas." },
  "/combat/character-builder": { title: "Character Builder", description: "Build characters with equipment, skills, and stat planning." },
  "/combat/multi-box": { title: "Multi-Box Farming", description: "Find builds for target stats using your profile characters and gear." },
  "/combat/multi-box/favorites": { title: "Favorite Builds", description: "Reopen saved farming builds without searching again." },
  "/combat/multi-box/match-stats": { title: "Match Stats", description: "Find legal character and equipment builds for your stat targets." },
  "/combat/multi-box/simulator": { title: "Farming Simulator", description: "Test your farming team in the battle simulator." },
  "/combat/formulas": { title: "Combat Formulas", description: "Explore native damage, magic, arrow skills, and target selection." },
  "/loadout": {
    title: "Combat Hub",
    description: "Build characters, plan multi-box farming teams, and explore combat formulas.",
  },
  "/eggs-pets-monsters": {
    title: "Kingdom Adventurers Eggs, Pets, and Monsters",
    description: "Plan Kingdom Adventurers eggs, pets, and monsters with egg outcomes, feed items, spawn locations, detailed stats, growth data, and level-based comparisons.",
  },
  "/eggs": {
    title: "Kingdom Adventurers Eggs and Pets",
    description: "Plan Kingdom Adventurers eggs and pets with hatching, compatibility, and pet data.",
  },
  "/monsters": {
    title: "Kingdom Adventurers Monster Database",
    description: "Look up Kingdom Adventurers monster spawns, treasure drops, XP, egg colours, innate skills, and stats by level.",
  },
  "/monsters-pets": {
    title: "Kingdom Adventurers Monsters and Pets",
    description: "Browse detailed Kingdom Adventurers monster and pet data, including spawn locations, base stats, growth, levels, and stat comparisons.",
  },
  "/monster-pet-stats": {
    title: "Kingdom Adventurers Monster Pet Stats",
    description: "Compare Kingdom Adventurers monster and pet stats with base levels, growth values, and level-based stat tables for stronger team planning.",
  },
  "/monster-xp": {
    title: "Kingdom Adventurers Monster XP per Kill",
    description: "Calculate expected Kingdom Adventurers battle XP per kill by area level, terrain, combat monster pool, and XP Up skills.",
  },
  "/item-sources": {
    title: "Kingdom Adventurers Item and Skill Sources",
    description: "Search Kingdom Adventurers items and skills to find their monster, Treasure lookup, shop, dungeon, Kairo Room, Wairo Dungeon, and daily-rank sources.",
  },
  "/shops": {
    title: "Kingdom Adventurers Shop Database",
    description: "Search Kingdom Adventurers shop unlocks, furniture, weapons, armor, accessories, items, restaurants, and skills.",
  },
  "/research": {
    title: "Kingdom Adventurers Research Database",
    description: "Browse Kingdom Adventurers research data with all entries, equipment and item unlocks, facility research, max levels, and requirement items.",
  },
  "/training-facilities": {
    title: "Kingdom Adventurers Training Facilities",
    description: "Track Kingdom Adventurers training facilities and future planning tools for training-focused town progression.",
  },
  "/houses": {
    title: "Kingdom Adventurers Houses & Plots",
    description: "Compare houses, plot sizes, building costs, owner jobs, beds, shelves and monster rooms.",
  },
  "/facilities": {
    title: "Kingdom Adventurers Facilities: Upgrade Costs and Times",
    description: "Look up town facility upgrades, construction times, costs, storage, production and map unlocks.",
  },
  "/survey": {
    title: "Kingdom Adventurers Survey Planner",
    description: "Plan Kingdom Adventurers surveys, map exploration, rewards, and town progression.",
  },
  "/survey-planner": {
    title: "Kingdom Adventurers Survey Planner",
    description: "Plan Kingdom Adventurers surveys, map exploration, rewards, and town progression.",
  },
  "/timed-events": {
    title: "Kingdom Adventurers Timed Events",
    description: "Track Kingdom Adventurers timed events, weekly activities, gacha events, dungeons, and reward planning.",
  },
  "/briefing-room": {
    title: "Kingdom Adventurers Briefing Room Missions",
    description: "See today’s and tomorrow’s Briefing Room missions, progression-scaled goals and rewards, monster spawn data, and the monthly specific-monster schedule.",
  },
  "/weekly-conquest": {
    title: "Kingdom Adventurers Weekly Conquest",
    description: "Plan Kingdom Adventurers weekly conquest fights, rewards, timing, and event progress.",
  },
  "/wario-dungeon": {
    title: "Kingdom Adventurers Wairo Dungeon",
    description: "Use Kingdom Adventurers Wairo Dungeon data for event planning, rewards, and progression.",
  },
  "/daily-rank-rewards": {
    title: "Kingdom Adventurers Daily Rank Rewards",
    description: "Check Kingdom Adventurers daily rank rewards and plan collection timing.",
  },
  "/job-center": {
    title: "Kingdom Adventurers Job Center",
    description: "Review Kingdom Adventurers Job Center data, unlocks, and job planning details.",
  },
  "/kairo-room": {
    title: "Kingdom Adventurers Kairo Room",
    description: "Find Kingdom Adventurers Kairo Room data, rewards, and planning details.",
  },
  "/battle-replay": {
    title: "Kingdom Adventurers Battle Replay",
    description:
      "First-pass visual replay of Wairo Dungeon and Kairo Room fights using original battle assets: arena, units, damage numbers, status labels, skill balloons and hit effects.",
  },
  "/gacha-events": {
    title: "Kingdom Adventurers Gacha Events",
    description: "Track Kingdom Adventurers gacha events, banners, timing, and reward planning.",
  },
  "/town-rank": {
    title: "Kingdom Adventurers Town Rank",
    description: "Plan Kingdom Adventurers town rank progression, unlocks, requirements, and rewards.",
  },
  "/world-map": {
    title: "Kingdom Adventurers Tile Map & Annotation Tools",
    description: "Explore the Kingdom Adventurers tile map, inspect locations and annotate exploration plans with drawing, road and deployment tools.",
  },
  "/world-map-v2": {
    title: "Kingdom Adventurers Interactive World Map: Levels & Resources",
    description: "Explore Kingdom Adventurers terrain, area levels, facilities and resource locations in isometric or top view. Switch map layers and plan your next area.",
  },
  "/map-rewards": {
    title: "Kingdom Adventurers Map Rewards: Area Chests & Boss Unlocks",
    description: "Look up Kingdom Adventurers area chest contents, recruits, Town Halls, and facility unlocks by level or world map location.",
  },
  "/world-builder": {
    title: "Kingdom Adventurers World Builder & Town Layout Planner",
    description: "Plan towns, land plots and indoor facilities on the world map. Save your kingdom in your browser.",
  },
  "/map-2-testing": {
    title: "Kingdom Adventurers Map 2 Testing",
    description: "Review Kingdom Adventurers map testing data for exploration and progression planning.",
  },
  "/terrain-composition-lab": {
    title: "Kingdom Adventurers Terrain Composition Lab",
    description: "Test base terrain and nature or object composition in an isolated lab with offsets, anchors, source modes, and draw order controls.",
  },
  "/guides": {
    title: "Kingdom Adventurers Guides: Progression, Jobs & Resident Stats",
    description: "Find Jaza's Kingdom Adventurers playthrough, the jobs and awakening overview, resident stat explanations and community strategy guides.",
  },
  "/add-friends": {
    title: "Kingdom Adventurers Add Friends",
    description: "Join the active Kingdom Adventurers friends pool with your profile display name and game ID.",
  },
  "/player-profile": {
    title: "Player Profile",
    description: "Manage your Kingdom Adventurers profile, equipment collection, characters, and valuables.",
  },
  "/playthrough-guide": {
    title: "Kingdom Adventurers Progression & Playthrough Guide by Jaza",
    description: "Follow Jaza's Kingdom Adventurers progression guide, from your first town and clearing fog to research, marriage, surveys and level 999 children.",
  },
  "/updates": {
    title: "Kingdom Adventurers Tool Updates",
    description: "See recent updates to the Kingdom Adventurers community tools, databases, and calculators.",
  },
  "/chaos-setup-lab": {
    title: "Kingdom Adventurers Chaos Stone Setup",
    description: "Plan Chaos Stone placement and explore the setup in the world workspace.",
  },
  "/event-reminders": {
    title: "Kingdom Adventurers Event Reminders",
    description: "Set up reminders for Kingdom Adventurers events and activities.",
  },
  "/battle-setup": {
    title: "Kingdom Adventurers Battle Setup",
    description: "Choose characters, equipment, skills and encounters for battle planning.",
  },
  "/strategy-search": {
    title: "Kingdom Adventurers Strategy Search",
    description: "Explore battle strategy search tools for Kingdom Adventurers.",
  },
  "/battle": {
    title: "Kingdom Adventurers Battle Simulator",
    description: "Test character and team setups in the Kingdom Adventurers battle simulator.",
  },
  "/sync-devices": {
    title: "Kingdom Adventurers Sync Devices",
    description: "Sync Kingdom Adventurers tool settings and planning data across your devices.",
  },
};

export function getSeoMeta(pathname: string): SeoMeta {
  const cleanPath = canonicalPath(pathname);
  if (!isKnownPage(cleanPath)) return { title: "Page not found", description: "Browse Kingdom Adventurers tools, databases and guides.", canonicalPath: cleanPath };

  if (cleanPath.startsWith("/jobs/")) {
    const jobName = decodeURIComponent(cleanPath.replace("/jobs/", ""));
    return {
      title: `${jobName} Job Stats - Kingdom Adventurers`,
      description: `View ${jobName} job stats, rank scaling, skills, ranges, battle type, and equipment access in Kingdom Adventurers.`,
      canonicalPath: cleanPath,
    };
  }

  if (cleanPath.startsWith("/shops/")) {
    const slug = cleanPath.replace("/shops/", "");
    const shop = SHOP_RECORDS.find((record) => record.slug === slug);
    const shopName = shop?.title ?? slug.split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");

    return {
      title: `${shopName} - Kingdom Adventurers Shop Database`,
      description: `Search ${shopName} items, unlocks, costs, and shop data for Kingdom Adventurers.`,
      canonicalPath: cleanPath,
    };
  }

  if (cleanPath.startsWith("/guides/")) {
    if (cleanPath === "/guides/what-is-the-best-job") return {
      title: "What is the best Job.",
      description: "What Kingdom Adventurers jobs share, how they differ, and which jobs to consider for your first level 999.",
      canonicalPath: cleanPath,
    };
    if (cleanPath === "/guides/stat-effects") return {
      title: "Resident Stats - Kingdom Adventurers Guide",
      description: "Learn how Move, Heart, Dexterity, Intelligence, Gathering and Vigor help your residents work and explore.",
      canonicalPath: cleanPath,
    };
    const guideName = decodeURIComponent(cleanPath.replace("/guides/", "")).replace(/-/g, " ");
    return {
      title: `${guideName} - Kingdom Adventurers Guide`,
      description: `Read the ${guideName} guide for Kingdom Adventurers strategy, planning, and community tips.`,
      canonicalPath: cleanPath,
    };
  }

  const meta = ROUTE_SEO[cleanPath] ?? {
    title: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
  };

  return { ...meta, canonicalPath: cleanPath };
}

export function encodeCanonicalPath(path: string) {
  if (path === "/") return "/";

  return path
    .split("/")
    .map((part) => {
      try {
        return encodeURIComponent(decodeURIComponent(part));
      } catch {
        return encodeURIComponent(part);
      }
    })
    .join("/");
}

