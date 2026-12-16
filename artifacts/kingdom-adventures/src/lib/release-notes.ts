// Add a short entry here with each player-facing release. Use the release date
// when known. Group related changes and link to the tool players can open.
type ReleaseNote = {
  date: string;
  title: string;
  changes: ReadonlyArray<{ label: string; href: string; description: string }>;
  images?: ReadonlyArray<{ label: string; src: string; alt: string; caption: string; width?: number; height?: number }>;
};

export const latestReleaseNote: ReleaseNote = {
  date: "2026-12-16",
  title: "Marriage & Weekly Conquest",
  changes: [
    { label: "Marriage Compatibility", href: "/marriage/compatibility", description: "Filter the marriage table by multiple jobs on either parent’s side." },
    { label: "Job profiles", href: "/jobs", description: "Job profiles now show the combined awakenings and diamond cost for a Lv 999 child (excluding parent purchases)." },
    { label: "Weekly Conquest", href: "/weekly-conquest", description: "The Weekly Conquest calendar is easier to find, with larger reward icons and exact minimum spawn levels." },
  ],
};

const eggHatchingReleaseNote: ReleaseNote = {
  date: "2026-12-09",
  title: "Clearer egg hatching",
  changes: [
    { label: "Eggs & Pets", href: "/eggs?view=planner", description: "The pet picker now shows each monster and its egg. Hatch categories show percentages, with Low again replacing Over." },
    { label: "Monster Database", href: "/monsters", description: "Hatching details use the same category labels and percentages." },
  ],
  images: [
    { label: "Before", src: "/updates/egg-pet-picker-before-mobile.png", alt: "Pet picker showing egg icons before monster names and egg colours in brackets.", caption: "Pet picker · Before", width: 324, height: 324 },
    { label: "After", src: "/updates/egg-pet-picker-after-mobile.png", alt: "Pet picker showing monster sprites beside names and an egg icon immediately after each name.", caption: "Pet picker · After", width: 324, height: 324 },
  ],
};

const jobProfilesReleaseNote: ReleaseNote = {
  date: "2026-12-08",
  title: "Individual job profiles",
  changes: [
    { label: "Jobs", href: "/jobs", description: "Job profiles improved." },
  ],
  images: [
    { label: "Before", src: "/updates/job-profiles-mage-before.jpg", alt: "Original Mage job page before the redesign, with stat cards, text-only skills and shops, numeric ranges and individual marriage cards.", caption: "Original Mage page · Full page", width: 1440, height: 2491 },
    { label: "After", src: "/updates/job-profiles-mage-after.jpg", alt: "Redesigned Mage job page with larger readable text, compact stats, character on the right, illustrated shop, range diagrams and compatibility tables.", caption: "Redesigned Mage page · Full page", width: 1440, height: 1000 },
  ],
};

export const releaseNotes: ReadonlyArray<ReleaseNote> = [
  latestReleaseNote,
  eggHatchingReleaseNote,
  jobProfilesReleaseNote,
  {
    date: "2026-12-03",
    title: "Equipment Stats",
    changes: [
      { label: "Equipment Stats", href: "/equipment-stats", description: "Enhanced the equipment loadout comparison in Equipment Stats." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Marriage Simulator and Gacha Events",
    changes: [
      {
        label: "Marriage Simulator",
        href: "/marriage/simulator",
        description: "Improved side-by-side comparison.",
      },
      { label: "Gacha Events", href: "/gacha-events", description: "Updated the page with a cleaner design." },
    ],
  },
  {
    date: "2026-11-29",
    title: "Marriage compatibility and awakenings",
    changes: [
      { label: "Marriage Simulator", href: "/marriage/simulator", description: "Choose either parent to see a coloured compatibility grade and percentage beside each job in the other parent’s dropdown. Father and Mother now have separate, centred panels, with job, rank and awakening on one line even on phones." },
      { label: "Marriage Diamond Cost", href: "/marriage-diamond-cost", description: "Look up how many awakenings the parents need between them for a Lv 999 child. The A–E affinity tables show the parents’ contribution, the same-rank bonus and the total before affinity applies. The same breakdown appears for your selected pair, with softer colours in dark mode." },
    ],
  },
  {
    date: "2026-11-26",
    title: "Town Rank and Item Reference",
    changes: [
      { label: "Town Rank", href: "/town-rank", description: "Cleaned up the Town Rank page." },
      { label: "Item Reference", href: "/shops/items-reference", description: "Moved Item Reference from Shops to Miscellaneous and redesigned the page. The new Facilities view groups items by the facility that produces them." },
      { label: "Marriage Diamond Cost", href: "/marriage-diamond-cost", description: "Calculate the diamonds and copper needed to buy and awaken A- or S-rank parents for a Lv 999 child. Compare pairings by affinity and adjust prices for your Diamond Guides. Copper totals assume full starting stock at the Job Center." },
      { label: "Marriage Simulator", href: "/marriage/simulator", description: "See the combined parent awakenings needed for Lv 999 and how many you’re missing. Scholar now uses Rank F." },
      { label: "Job Center", href: "/job-center", description: "See diamond prices, starting stock, copper restock fees, and awakening points per copy. Select how many Diamond Guides you own to update the prices." },
      { label: "Job Database", href: "/jobs", description: "Added Rank F to the filter so you can see Scholar’s stats. Fixed Rank B Artist’s sprite and updated the job previews’ idle animation." },
    ],
  },
  {
    date: "2026-11-17",
    title: "Map Rewards and Valuables",
    changes: [
      { label: "Miscellaneous", href: "/miscellaneous", description: "Open Map Rewards and Valuables from Miscellaneous on the home page." },
      { label: "Map Rewards", href: "/map-rewards", description: "Look up chest contents, recruits, Town Halls and facility unlocks for all 100 map areas. Hover over an icon for its name and quantity, or tap an area to open its reward card. Gate artwork now shows both doors." },
      { label: "Valuables", href: "/valuables", description: "Browse 228 numbered Treasures across 15 types. See their effects, Treasure Room requirements and costs, area chest locations, and Underground Arena milestones." },
      { label: "Item & Skill Sources", href: "/item-sources", description: "Area rewards and normal caves use the area's level in source labels." },
      { label: "Combat Formulas", href: "/combat/formulas", description: "The Magic tab now states that the difference between Fire, Ice, and Lightning at matching tiers is only visual." },
    ],
  },
  {
    date: "2026-11-16",
    title: "Easier access to tools, treasure sources, and combat guides",
    changes: [
      { label: "Miscellaneous", href: "/miscellaneous", description: "Open Items, World Builder, and Town Rank from the home page. Items and World Builder are easier to find, and Town Rank no longer requires a direct link." },
      { label: "Item & Skill Sources", href: "/item-sources", description: "Fixed a bug that left some items and skills out of the source lookup. Find skills like Armor Breaker II and see which job and rank they come with. Craftable skills show the required Studio level and INT. Treasure lookup shows all matches at once, with source icons to help you spot caves, events, and monster drops before opening a result." },
      { label: "Combat Formulas", href: "/combat/formulas", description: "Open Combat Formulas from Guides and compare the reach, coverage, and MP cost of Area Attack, Direct Attack, Arrows, and Magic in battle and on the town map." },
      { label: "What is the best Job.", href: "/guides/what-is-the-best-job", description: "Compare what jobs can build and equip, which skills they can use, and how their ranges and training costs differ. The guide also explains what to look for when choosing your first level 999 character." },
    ],
  },
  {
    date: "2026-11-11",
    title: "Easier lookups for jobs, marriage, monsters, and eggs",
    changes: [
      { label: "World Map", href: "/world-map-v2", description: "See the Peace Level, Town Hall, and collection requirements for opening new areas." },
      { label: "Monster Database", href: "/monsters", description: "Look up spawns, loot, XP per kill, and stats by level in one place. Expand Hatching to see the egg colour, required stat, and point ranges. You can also check the monster’s innate skill and which item unlocks its second skill slot." },
      { label: "Job Database", href: "/jobs", description: "Use the simpler reference table to check job stats, EXP requirements, equipment access, and deployment cost. The Advanced Job Table and Advanced Compare are available from the same page." },
      { label: "Marriage Compatibility", href: "/marriage/compatibility", description: "Browse the colour-coded table or switch to the interactive view. Filter by parent jobs and affinity. The table uses the available width on desktop and scrolls sideways on phones while the first parent column stays visible." },
      { label: "Eggs & Pets", href: "/eggs", description: "Use the reference table to compare hatch thresholds, starting skills, and second-skill items. The Feeding Planner shows how many items to feed to reach each band." },
    ],
  },
  {
    date: "2026-10",
    title: "Combat Hub, profile builds, and equipment tools",
    changes: [
      { label: "Combat Hub", href: "/combat", description: "Set up battles, build characters, and browse farming strategies. Multi-Box Farming can search for equipment based on your profile and shows which results have been tested." },
      { label: "Player Profile", href: "/player-profile", description: "Manage multiple game accounts and link sign-in methods. Your saved collections can follow your website account across devices." },
      { label: "Equipment", href: "/equipment", description: "Use the Shooting Range to compare equipment options and browse crafting information in more compact columns." },
      { label: "Chaos Setup Lab", href: "/chaos-setup-lab", description: "Use either placement mode and keep placing stones without reselecting the tool after each placement." },
      { label: "Resident Stat Guide", href: "/guides/stat-effects", description: "See what resident stats do in and out of battle." },
      { label: "Timed Events", href: "/timed-events", description: "Kairo Room and Wairo Dungeon loot is easier to browse by difficulty." },
    ],
  },
  {
    date: "2026-09",
    title: "World Builder, player profiles, and more ways to look things up",
    changes: [
      { label: "World Builder", href: "/world-builder", description: "Plan town layouts on the world map and place facilities, pets, and dungeons." },
      { label: "Item & Skill Sources", href: "/item-sources", description: "Look up where items and skills come from, including monster treasure boxes, cave rewards, and shops." },
      { label: "Monster XP per Kill", href: "/monster-xp", description: "Compare XP by area level and terrain, including the effect of XP Up skills." },
      { label: "Add Friends", href: "/add-friends", description: "Share your game friend code and browse other players’ listings." },
      { label: "Player Profile", href: "/player-profile", description: "Track your characters and equipment for use in planners." },
      { label: "Training Facilities", href: "/training-facilities", description: "Check training XP and valid surround layouts." },
      { label: "Briefing Room", href: "/briefing-room", description: "Check the mission schedule." },
      { label: "Shops", href: "/shops", description: "Browse copper and silver shops, including the Zoo and Orchard." },
    ],
  },
  {
    date: "2026-06",
    title: "Event reminders and clearer game data",
    changes: [
      { label: "Timed Events", href: "/timed-events", description: "Set up Telegram or Discord reminders for game events." },
      { label: "Guides", href: "/guides", description: "Guides gained more game icons for jobs, skills, items, and facilities." },
      { label: "Research", href: "/research", description: "Research and Training Facilities gained stat icons and stat filtering." },
    ],
  },
  {
    date: "2026-05",
    title: "Survey Planner and Weekly Conquest",
    changes: [
      { label: "Survey Planner", href: "/survey", description: "Enter progress by time, check your surveyed count, and use a layout designed for phones." },
      { label: "Weekly Conquest", href: "/weekly-conquest", description: "Choose a campaign manually and see its monster target counts." },
    ],
  },
];
