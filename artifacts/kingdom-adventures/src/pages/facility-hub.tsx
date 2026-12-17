import { useState, useEffect, type ReactNode } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Search, ChevronRight, House, X } from "lucide-react";
import {
  getFacilityIcon,
  getFacilityIconByName,
  getItemIcon,
  getFurnitureIcon,
} from "@/lib/equipment-icons";
import { Card } from "@/components/ui/card";
import { FACILITIES } from "@/game-data/facilities";
import { FACILITY_TUTORIALS } from "@/game-data/research-availability";
import { DATA_ONLY_LABEL, DATA_ONLY_NOTE, dataOnlyFacility } from "@/game-data/facility-availability";
import { Badge } from "@/components/ui/badge";
import { getTownHallUpgradeCosts } from "@/game-data/town-hall-upgrade";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ToolIdentityArtwork } from "@/components/ka/tool-identity";
import { MaterialIcon } from "@/lib/material-icons";
import cave from "@/game-data/legendary-cave-drops.json";
import { getSkillIcon } from "@/lib/skill-icons";
import trades from "@/game-data/trading-post.json";
import rawData from "@/game-data/facility-hub.json?raw";
import "./facility-hub.css";

type Costs = Record<string, number>;
type Row = {
  level: number;
  values: number[];
  nextBaseSeconds?: number;
  nextItems?: Costs;
  nextMaterials?: Costs;
  ore?: { workers: number; emptySeconds: number; perHour: number }[];
  millisecondsPerEnergy?: number;
};
type Entry = {
  range: number;
  id: number;
  name: string;
  alias: string;
  tab: string;
  size: string;
  summary: string;
  status: string;
  mapUnlock: number | null;
  mapLevels: number[];
  effects: { name: string }[];
  static: { name: string; base: number }[];
  warehouse: { material: number; capacity: number } | null;
  grants: {
    areaLevels: number[];
    qty: number;
    surveys: { id: number; job: string | null; limit: number }[];
  }[];
  gifts: { source: string; action: number[]; conditions: string[] }[];
  recipes: { name: string; INT: number; level: number }[];
  itemPool: { id: number; name: string; INT: number; state: string }[];
  research: {
    id: number;
    name: string;
    completionLimit: number;
    perCompletion: number;
    discovery: string;
    bestRank: number | null;
    requirements: string[];
    triggers: { source: string; conditions: string[] }[];
    firstResources: Costs;
    timeSeconds: number[];
  }[];
  buildMin: Costs;
};
type PlotRow = {
  id: number;
  name: string;
  job: string;
  fixtures: { name: string; role: string; facility: number | null }[];
  sizes: {
    size: string;
    capacity: number;
    extraBeds: number;
    shelves: number;
    monsterRooms: number;
  }[];
};
const data: {
  f: Entry[];
  plots: PlotRow[];
  towns: {
    id: number;
    level: number;
    boss: string;
    bossLevel: number;
    sprite: string;
  }[];
  ranks: { seconds: number; residents: number }[];
  levels: Record<number, Row[]>;
} = JSON.parse(rawData);
const levels = data.levels;
// Both map sites use the same Port. The older directory used dock piece #10 for the second location.
const portAreas = data.f
  .filter((a) => a.id === 7 || a.id === 10)
  .map((a) => a.mapUnlock)
  .filter((v): v is number => v != null)
  .sort((a, b) => a - b);
const facilities = data.f
  .filter((a) => a.id !== 10)
  .map((a) => {
    if (a.id === 7) return { ...a, mapLevels: portAreas };
    if (dataOnlyFacility(a.id)) return { ...a, research: [] };
    return a;
  });
const facilityId = (id: string | null) => (id === "10" ? "7" : id);
const groups: Record<string, string> = {
  all: "All facilities",
  materials: "Materials",
  env: "Environment",
  amenity: "Amenities",
  indoors: "Indoors",
  map: "Map",
  recipes: "Workbenches",
  research: "Research",
  storage: "Storage",
};
const siteLinks: Record<number, string> = {
  168: "/weekly-conquest",
  174: "/job-center",
  180: "/kairo-room",
  200: "/equipment-exchange",
};
const tips: Record<number, string> = {
  156: "Place a Crib in a married couple’s home to let them have children.",
  189: "Children grow up here. Their rank determines how long it takes.",
  196: "An endless dungeon in Area Lv. 120. Every floor has a chest along the way and another at the end.",
  239: "Build an Airport to welcome visitors by airship.",
  201: "Sell items, equipment and skills for Copper Coins in Area Lv. 40.",
  7: "Both Ports share one upgrade level. Higher levels extend visits and increase the Food cost at certain levels.",
  30: "Expands your territory by 8 tiles on each side. The Nighttime Meeting Place has no lookout slot.",
  31: "Assign one ally to take the night shift. The Low Watchtower extends your territory by 10 tiles on each side.",
  32: "Assign one ally to take the night shift. The Turret extends your territory by 12 tiles on each side.",
  17: "Each of four area clears gives you another Town Hall. Raising your town rank expands the town you already have.",
  90: "Leveling increases how many animals can appear before you need another Apple.",
  46: "All miners draw from one deposit. When it empties, the mine takes 30 minutes to refill.",
  45: "Miners share one deposit. Another worker empties it sooner, but the refill still takes the same time.",
  74: "A Researcher with a Research Lab at home can work there, leaving this outdoor station free for someone else.",
  108: "The resident Researcher can use this station at home, leaving a limited outdoor lab free.",
  44: "Build a Ranch to unlock the Monster Feed tutorial. Look for Farm in research.",
  47: "The mine holds 50 Energy at every level. Upgrading it produces Energy faster.",
  191: "Three surveys offer two Chaos Stones each. The area level 5100 reward adds another.",
  42: "Grow Grass here. Replenish the field with Farm Produce after its uses run out.",
  43: "Replenish the plantation with Nuts when it runs out of uses.",
};
const subtitles: Record<number, string> = {
  17: "Town unlocks & rank",
  90: "Animal spawns & refills",
  46: "Ore output & staffing",
  45: "Ore output & staffing",
  74: "Researcher assignments",
  194: "Egg storage",
  47: "Energy per unit",
  42: "Grass & harvests",
  191: "Survey rewards",
  44: "Monster Feed unlock",
};
const name = (a: Entry) => {
  const research = a.research[0];
  if (research && FACILITY_TUTORIALS[research.id]) return `${a.name} (${research.name})`;
  return a.id === 46
    ? "Mystic Ore Mine"
    : a.id === 45
      ? "Ore Mine"
      : a.id === 47
        ? "Energy Mine"
        : a.name;
};
const hint = (a: Entry) =>
  subtitles[a.id] ??
  (a.warehouse
    ? "Fixed storage"
    : a.recipes.length
      ? a.recipes.length + " recipes"
      : a.mapUnlock
        ? "Area Lv. " + a.mapUnlock
        : groups[a.tab]);
const time = (n: number) =>
  [
    Math.floor(n / 3600) + "h",
    Math.floor((n % 3600) / 60) + "m",
    (n % 60) + "s",
  ]
    .filter((x) => !x.startsWith("0"))
    .join(" ") || "0s";
const ENERGY_MINE_ID = 47;
const ENERGY_MINE_CAPACITY = 50;
const energyMineTiming = [
  { name: "Time for 1 Energy", units: 1 },
  { name: "Time to full", units: ENERGY_MINE_CAPACITY },
] as const;

function formatEnergyTime(milliseconds: number) {
  const seconds = Math.round(milliseconds / 1000);
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function energyIntervalsByLevel(rows: Row[]) {
  // The source interval is a ratio of two independently rounded stats.
  // Ignore tiny reversals from that rounding: upgrades don't slow the mine.
  let fastest = Infinity;
  return new Map(rows.flatMap(({ level, millisecondsPerEnergy }) => {
    if (millisecondsPerEnergy === undefined) return [];
    fastest = Math.min(fastest, millisecondsPerEnergy);
    return [[level, fastest] as const];
  }));
}

const energyIntervals = energyIntervalsByLevel(levels[ENERGY_MINE_ID] ?? []);

function upgradeEffects(a: Entry) {
  const effects = a.effects.flatMap<{
    name: string;
    read: (row: Row) => number | undefined;
    format: (value: number) => string;
  }>(({ name }, i) => {
    if (
      a.id === ENERGY_MINE_ID &&
      (name === "Deposit / capacity" || name === "Full production time (s)")
    ) return [];
    return [{
      name: a.id === 7 && name === "Work cost" ? "Food per visit" : name,
      read: (row: Row) => row.values[i],
      format: (value: number) => String(value),
    }];
  });

  if (a.id === ENERGY_MINE_ID) {
    for (const { name, units } of energyMineTiming) {
      effects.push({
        name,
        read: (row) => {
          const interval = energyIntervals.get(row.level);
          return interval === undefined ? undefined : interval * units;
        },
        format: formatEnergyTime,
      });
    }
  }
  return effects;
}

const path = (id: number) => "/facilities?detail=" + id;
function FacilityDescription({ id, text }: { id: number; text: string }) {
  if (id !== 101) return <p>{text}</p>;
  return (
    <p>
      <q>{text}</q>
      <span className="block mt-1 text-sm italic text-muted-foreground">
        Only fits one resident. The pillow called dibs on the other side.
      </span>
    </p>
  );
}

function TileSize({ size }: { size: string }) {
  const [width, height] = size.split("×").map(Number);
  const count = width * height;
  const label = size + " · " + count + (count === 1 ? " tile" : " tiles");
  const cell = Math.min(7, Math.floor(22 / Math.max(width, height)) - 1);
  return (
    <span className="fg-footprint" role="img" aria-label={label} title={label}>
      <span
        aria-hidden="true"
        className="fg-cells"
        style={{ gridTemplateColumns: "repeat(" + width + ", " + cell + "px)" }}
      >
        {Array.from({ length: count }, (_, i) => (
          <i key={i} style={{ height: cell }} />
        ))}
      </span>
    </span>
  );
}

function Art({ a }: { a: Entry }) {
  const icon =
    getFacilityIcon(a.id) ||
    getFacilityIconByName(a.alias || a.name) ||
    getFurnitureIcon(a.name) ||
    getItemIcon(a.name);
  return icon ? (
    <img className="fh-art" src={icon} alt="" loading="lazy" />
  ) : (
    <House aria-hidden />
  );
}
function Qty({ costs, discount = 0 }: { costs: Costs; discount?: number }) {
  return (
    <div className="fh-qty">
      {Object.entries(costs)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => {
          const index = ["Grass", "Wood", "Food", "Ore", "Mystic Ore"].indexOf(
              k,
            ),
            icon = getItemIcon(k);
          return (
            <span key={k}>
              {index >= 0 ? (
                <MaterialIcon id={index} size={21} />
              ) : icon ? (
                <img src={icon} width={22} alt="" />
              ) : null}
              {k} <b>×{Math.round(n * (1 - discount))}</b>
            </span>
          );
        })}
    </div>
  );
}
function Stats({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="fh-stats">
      {items.map(([t, v]) => (
        <div key={t}>
          <small>{t}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}
function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="fh-block">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
function Level({
  value,
  set,
  rank = false,
  shared = false,
}: {
  value: number;
  set: (n: number) => void;
  rank?: boolean;
  shared?: boolean;
}) {
  return (
    <div className="fh-level">
      <b>{rank ? "Town rank" : shared ? "Shared level" : "Level"}</b>
      <button
        aria-label="Decrease level"
        disabled={value <= 1}
        onClick={() => set(value - 1)}
      >
        −
      </button>
      <select
        aria-label="Select level"
        value={value}
        onChange={(e) => set(+e.target.value)}
      >
        {Array.from({ length: 99 }, (_, i) => (
          <option key={i}>{i + 1}</option>
        ))}
      </select>
      <button
        aria-label="Increase level"
        disabled={value >= 99}
        onClick={() => set(value + 1)}
      >
        +
      </button>
    </div>
  );
}
const tutorialSteps: Record<string, string> = {
  FriendlyRateMoreThan1: "A couple has reached 1% Affection",
  "TownsNum 2 1": "Establish a second town",
  "LowHpNum 1 1": "At least one resident has low HP",
  "AreaOpen 15": "Open Area Lv. 7",
  "Tutorial 0 completed": "Complete the opening building tutorial",
  "Tutorial 2 completed": "Give the monarch a plot",
  "Tutorial 5 completed": "Build a Storehouse and a Royal Room",
  "Tutorial 28 completed": "Complete the second town tutorial",
  "Event 351 completed": "Finish the Town Hall introduction",
  "Resource 1 ≤ 1": "Grass stock ≤ 1",
  "Resource 2 ≤ 1": "Wood stock ≤ 1",
  "Children ≥ 1": "Have your first child",
};
function conditions(terms: string[]) {
  return terms.map((term) => tutorialSteps[term] ?? term).join(" · ");
}

// Tutorial 116 grants the Crib directly. Research 273 has no confirmed
// discovery trigger. Tutorial 117 checks for a placed Crib, not a birth.
function FamilyUnlock({ id }: { id: number }) {
  return (
    <>
      <Block
        title={
          id === 156 ? "How to get your first Crib" : "How to get Day Care"
        }
      >
        {id === 156 ? (
          <>
            <p>
              Build your third <Link href={path(17)}>Town Hall</Link> and marry
              a couple. Once both are done, tap <b>Build a Baby Crib</b> in the
              tutorial list to receive one Crib.
            </p>
            <p>
              The tutorial also checks for town rank 2 and a couple who have
              reached 1% Affection. You can get the Crib before the couple
              reaches 200%.
            </p>
          </>
        ) : (
          <>
            <p>
              Place a <Link href={path(156)}>Crib</Link> in the couple’s home.
              Tap <b>Build a Day Care</b> in the tutorial list to receive one
              Day Care. You can build it before the first child is born.
            </p>
            <p>
              The tutorial requires town rank 2 and a couple who have reached 1%
              Affection.
            </p>
          </>
        )}
      </Block>
      {id === 156 ? (
        <Block title="When can the couple have children?">
          <Stats
            items={[
              ["First child", "200%"],
              ["Second child", "300%"],
              ["Per couple", "2 children"],
            ]}
          />
          <p>
            When the couple reaches the required Affection, tap the hand above
            the Crib. Placing the Crib also unlocks the{" "}
            <Link href={path(189)}>Day Care tutorial</Link>.
          </p>
          <p>
            <Link href="/marriage/guide">
              Marriage and child inheritance guide →
            </Link>
          </p>
        </Block>
      ) : (
        <Block title="How long until a child grows up?">
          <p>
            The timer starts at birth and runs in real time. Once the child has
            grown up, choose a job and a town for them.
          </p>
          {/* FamilySystem.GiveBirth indexes Define.CHILD_GROWTH_REQUIRED_TIMES by child rank. */}
          <div className="fh-child-ranks">
            {["F", "E", "D", "C", "B", "A", "S"].map((rank, i) => (
              <div key={rank}>
                <b>{rank}</b>
                <span>{24 + i * 4}h</span>
              </div>
            ))}
          </div>
          <p>
            Having your first child also opens the{" "}
            <Link href={path(239)}>Airport tutorial</Link>.
          </p>
        </Block>
      )}
    </>
  );
}
const chestNames = ["Black", "Gold", "Battle Bonus"];
const chestIcons = [37, 38, 61];
const totalWeight = cave.weights.reduce((a, b) => a + b, 0);
const percent = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: n < 0.01 ? 5 : 4 }) + "%";
const caveItems = cave.items
  .map((r) => ({
    ...r,
    chance: r.byChest.reduce(
      (sum, p, i) => sum + (p * cave.weights[i]) / totalWeight,
      0,
    ),
  }))
  .sort((a, b) => b.chance - a.chance || a.name.localeCompare(b.name));
function LegendaryCave() {
  const [query, setQuery] = useState("");
  const q = query.toLowerCase().trim();
  const matches = caveItems.filter((r) => r.name.toLowerCase().includes(q));
  return (
    <>
      <Block title="What drops on each floor?">
        <p>
          The first chest rolls one of three types. The odds stay the same from
          the first floor onward.
        </p>
        <div className="fh-chests">
          {chestNames.map((name, i) => (
            <div key={name}>
              <img src={"/treasure-icons/" + chestIcons[i] + ".png"} alt="" />
              <span>{name}</span>
              <b>{percent((100 * cave.weights[i]) / totalWeight)}</b>
            </div>
          ))}
        </div>
        <p>
          The separate <b>end chest</b> always contains{" "}
          <img
            className="fh-coin"
            src="/website_icons/items/item_012.png"
            alt=""
          />{" "}
          <b>1–3 Copper Coins</b>.
        </p>
      </Block>
      <Block title="First chest drop table">
        <p>
          Search for a reward to see its estimated chance per completed floor.
          The figures under each reward show the odds within that chest type.
          Estimates assume all 10 floor layouts are equally likely.
        </p>
        <div className="fh-trade-search">
          <input
            type="search"
            aria-label="Search cave drops"
            placeholder="Search drops"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <small role="status">
            {matches.length} / {caveItems.length}
          </small>
        </div>
        <div className="fh-cave-list">
          {matches.map((r) => {
            const icon =
              r.type === "skill"
                ? getSkillIcon(r.name)
                : r.type === "equipment"
                  ? "/website_icons/equipment/equip_" +
                    String(r.id).padStart(3, "0") +
                    ".png"
                  : r.type === "item"
                    ? getItemIcon(r.name)
                    : r.type === "furniture"
                      ? getFurnitureIcon(r.name)
                      : undefined;
            return (
              <div key={r.type + r.id}>
                {icon && <img alt="" loading="lazy" src={icon} />}
                <span>
                  {r.name}
                  {r.max > 1 && " ×" + r.min + "–" + r.max}
                  <small>
                    {r.byChest
                      .map((p, i) =>
                        p ? chestNames[i] + " " + percent(p) : null,
                      )
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <b>{percent(r.chance)}</b>
              </div>
            );
          })}
          {!matches.length && <p>No matching drops.</p>}
        </div>
        <small>
          The Copper Coin row counts only the first chest. The end chest pays
          separately.
        </small>
      </Block>
    </>
  );
}

function TradingPost() {
  const [group, setGroup] = useState("All");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = trades.filter(
    (t) =>
      (group === "All" || t.group === group) &&
      t.name.toLowerCase().includes(q),
  );
  return (
    <Block title="What can I sell?">
      <p>
        Each trade pays{" "}
        <img
          className="fh-coin"
          src="/website_icons/items/item_012.png"
          alt=""
        />{" "}
        <b>1 Copper Coin</b> to the selected town. The game lists goods you’ve
        discovered. You need the full quantity shown to make a trade.
      </p>
      <div className="fh-trade-tabs">
        {["All", "Consumables", "Items", "Equipment", "Skills"].map((g) => (
          <button
            type="button"
            key={g}
            aria-pressed={group === g}
            onClick={() => setGroup(g)}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="fh-trade-search">
        <input
          type="search"
          aria-label="Search trades"
          placeholder="Search trades"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <small role="status">
          {matches.length} {matches.length === 1 ? "trade" : "trades"}
        </small>
      </div>
      {matches.length ? (
        <ul
          className="fh-goods fh-trades"
          aria-label="Quantities per Copper Coin"
        >
          {matches.map((t) => (
            <li key={t.icon + t.name}>
              <img loading="lazy" src={"/website_icons/" + t.icon} alt="" />
              <span>{t.name}</span>
              <b>×{t.count}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p>No trades match this search.</p>
      )}
    </Block>
  );
}

function PossibleItems({ pool }: { pool: Entry["itemPool"] }) {
  const mixed = pool.some((z) => z.state !== pool[0].state);
  return (
    <Block title="Possible items">
      <p>
        {mixed
          ? "Each item has a prerequisite. The resident must also meet its INT requirement."
          : pool[0].state === "found"
            ? "Only items you’ve already discovered can appear. The resident needs at least the INT shown."
            : "Only items you’ve crafted before can appear. The resident needs at least the INT shown."}
      </p>
      <ul className="fh-goods">
        {pool.map((z) => (
          <li key={z.id}>
            <img
              src={
                "/website_icons/items/item_" +
                String(z.id).padStart(3, "0") +
                ".png"
              }
              alt=""
            />
            <span>
              {z.name}
              {mixed && (
                <small>
                  {z.state === "found" ? "Discover first" : "Craft first"}
                </small>
              )}
            </span>
            <b>INT {z.INT}</b>
          </li>
        ))}
      </ul>
    </Block>
  );
}

function Learn({ a }: { a: Entry }) {
  if (a.id === 156 || a.id === 189) return <FamilyUnlock id={a.id} />;
  if (a.id === 196) return <LegendaryCave />;
  if (a.id === 239)
    return (
      <Block title="How to get the Airport">
        <p>
          After your first child is born, tap <b>Build an Airfield</b> in the
          tutorial list to receive an Airport. The tutorial also checks for town
          rank 2 and 1% Affection.
        </p>
        <p>
          Build it to unlock the{" "}
          <Link href={path(240)}>Resource Center tutorial</Link>.
        </p>
      </Block>
    );
  const r = a.research[0],
    tutorial = r && FACILITY_TUTORIALS[r.id],
    plots = data.plots.filter((p) =>
      p.fixtures.some((z) => z.facility === a.id && z.role !== "floor"),
    );
  const areas = a.grants.flatMap((g) =>
      g.areaLevels.map((l) => "Lv. " + l + " ×" + g.qty),
    ),
    surveys = a.grants.flatMap((g) => g.surveys);
  if (
    !r &&
    !areas.length &&
    !surveys.length &&
    !plots.length &&
    !a.gifts.length &&
    !a.mapLevels.length &&
    !a.mapUnlock
  )
    return null;
  return (
    <Block title={a.id === 7 ? "Port locations" : "How to get it"}>
      {a.id === 90 && (
        <p>
          At town rank 2 or higher, recruit a Rancher. Follow the Farm tutorial,
          research Farm and build a <Link href={path(44)}>Ranch</Link>. Tap the
          next tutorial to discover Monster Feed.
        </p>
      )}
      {r?.discovery === "unresolved" ? (
        <p>Research unlock unconfirmed.</p>
      ) : r && (
        <>
          <p>
            <b>{r.name} research</b> ·{" "}
            {r.completionLimit < 0
              ? "Repeatable"
              : r.completionLimit + " completions"}{" "}
            · {r.perCompletion} per completion
          </p>
          {tutorial ? (
            <p>Town rank {tutorial.townRank} or higher. {tutorial.instruction}</p>
          ) : r.discovery === "rank and inventory" ? (
            <p>
              Reach town rank {r.bestRank} and have{" "}
              {r.requirements.join(" and ")} in stock. These are discovery
              checks.
            </p>
          ) : r.discovery === "initial" ? (
            <p>Available for research from the start.</p>
          ) : (
            a.id !== 90 &&
            r.triggers.map((t) => (
              <p key={t.source}>
                Tap the tutorial after meeting these conditions ·{" "}
                {conditions(t.conditions)}
              </p>
            ))
          )}
          <div className="fh-mini">
            First research · {time(r.timeSeconds[0])}
          </div>
          <Qty costs={r.firstResources as Costs} />
        </>
      )}
      {a.gifts.map((g) => (
        <p key={g.source}>
          Tutorial reward ×{g.action[2]} · {conditions(g.conditions)}
        </p>
      ))}
      {areas.length > 0 && <p>Area treasure · {areas.join(" · ")}</p>}
      {surveys.map((s) => (
        <p key={s.id}>
          Survey #{s.id} · {s.job} · limit {s.limit}
        </p>
      ))}
      {(a.mapLevels.length > 0 || a.mapUnlock != null) &&
        (a.id === 7 ? (
          <Stats
            items={a.mapLevels.map(
              (n) => ["Area Lv. " + n, "Port"] as [string, string],
            )}
          />
        ) : (
          <p>Map location · Area Lv. {a.mapLevels.join(", ") || a.mapUnlock}</p>
        ))}
      {plots.length > 0 && (
        <p>
          Included in{" "}
          {plots.map((z) => (
            <Link className="fh-link" key={z.id} href={"/houses?id=" + z.id}>
              {z.name}
            </Link>
          ))}
        </p>
      )}
    </Block>
  );
}
type Props = {
  tab: "houses" | "facilities";
  modifiers: ReactNode;
  resourceDiscount: number;
  timeDiscount: number;
};
function Detail({
  a,
  options,
  lv,
  set,
}: {
  a: Entry;
  options: Props;
  lv: number;
  set: (n: number) => void;
}) {
  const id = a.id,
    town = id === 17,
    feed = id === 90,
    mine = id === 45 || id === 46,
    w = a.warehouse,
    rows = levels[id];
  const [int, setInt] = useState(""),
    [recipe, setRecipe] = useState("");
  const unavailable = dataOnlyFacility(id);
  if (unavailable) {
    return (
      <div className="fh-hero">
        <div className="fh-portrait"><Art a={a} /></div>
        <div>
          <Badge variant="secondary">{DATA_ONLY_LABEL}</Badge>
          <h2>{name(a)}</h2>
          <p>{DATA_ONLY_NOTE}</p>
          <p>{unavailable.explanation}</p>
        </div>
      </div>
    );
  }
  const r = rows?.[lv - 1],
    next = rows?.[lv],
    rank = data.ranks[lv],
    th = town
      ? getTownHallUpgradeCosts(
          FACILITIES.find((f) => f.id === 17)!,
          lv,
          options.resourceDiscount,
        )
      : null;
  const value = (field: string, i = lv) =>
    rows?.[i - 1]?.values[a.effects.findIndex((z) => z.name === field)] ??
    a.static.find((z) => z.name === field)?.base;
  const effects = upgradeEffects(a);
  const cap = value("Deposit / capacity"),
    uses = value("Uses per reset"),
    refill = a.static.find((z) => z.name.startsWith("Refill"))?.base ?? 0;
  const recipes = a.recipes.filter(
    (z) =>
      z.name.toLowerCase().includes(recipe.toLowerCase()) &&
      (!int || z.INT <= +int),
  );
  const intro = w
    ? "Leveling improves durability. Storage stays fixed at every level."
    : (tips[id] ??
      (a.recipes.length
        ? "Check the workbench level and Intelligence needed for each recipe."
        : a.summary));
  return (
    <>
      <div className="fh-hero">
        <div className="fh-portrait">
          <Art a={a} />
        </div>
        <div>
          <div className="fh-mini">
            {groups[a.tab]} · <TileSize size={a.size} />{" "}
            {a.status === "Leveling disabled" ? " · No upgrades" : ""}
          </div>
          <h2>{name(a)}</h2>
          <FacilityDescription id={id} text={intro} />
          {siteLinks[id] && (
            <Link href={siteLinks[id]}>Open dedicated page →</Link>
          )}
        </div>
      </div>
      {id === 30 && (
        <Block title="Territory and staffing">
          <p>
            Territory expands without an assigned ally. Leveling raises HP and
            the nearby Intelligence and Love EXP bonuses. The 8-tile radius
            stays the same.
          </p>
          <p>
            For night duty, use a <Link href={path(31)}>Low Watchtower</Link> or{" "}
            <Link href={path(32)}>Turret</Link>.
          </p>
        </Block>
      )}
      {(id === 31 || id === 32) && (
        <Block title="What does the lookout do?">
          <Stats
            items={[
              ["Lookouts", "1 ally"],
              ["Night shift", "20:00–07:00"],
              ["Territory radius", a.range + " tiles"],
            ]}
          />
          <p>
            The assigned ally normally sleeps during the day and wakes at night.
            If a monster targets the tower while the lookout is at their post,
            the ally enters battle. An empty tower or a sleeping lookout does
            not qualify for that encounter.
          </p>
          <p>
            Lookouts skip ordinary rescue duty and the priority list for farm
            work. An injured ally may seek recovery before taking the post.
          </p>
          <p>
            The territory bonus works without a lookout. Leveling increases HP
            and nearby EXP bonuses. It leaves the territory radius and the
            single lookout slot unchanged.
          </p>
          <details>
            <summary>Eligible jobs</summary>
            <p>
              Guard, Knight, Mage, Paladin, Gunner, Archer, Ninja, Samurai,
              Viking, Pirate, Champion, Wizard, Scholar, Santa Claus, Guerilla,
              Magic Knight, Berserker and Royal. The Monarch is a separate job
              and does not qualify.
            </p>
          </details>
          <p>
            <Link href={path(id === 31 ? 32 : 31)}>
              Compare with the {id === 31 ? "Turret" : "Low Watchtower"} →
            </Link>
          </p>
        </Block>
      )}
      {town && (
        <Block title="How to get four more Town Halls">
          <p>
            Your first comes from the opening tutorial. Clear these areas in any
            reachable order for one more each.
          </p>
          <div className="fh-bosses">
            {data.towns.map((t) => (
              <div key={t.id}>
                <b>Area Lv. {t.level}</b>
                <img alt="" src={t.sprite} />
                <strong>{t.boss}</strong>
                <small>Boss Lv. {t.bossLevel}</small>
              </div>
            ))}
          </div>
        </Block>
      )}
      {w && (
        <Block title="Storage by grade">
          <div className="fh-grades">
            {facilities
              .filter(
                (z) =>
                  z.warehouse?.material === w.material &&
                  z.id !== 187 &&
                  z.id !== 188,
              )
              .map((z) => (
                <Link
                  key={z.id}
                  href={path(z.id)}
                  className={id === z.id ? "chosen" : ""}
                >
                  <Art a={z} />
                  <span>
                    {z.id < 206 ? "Standard" : "High grade"}
                    <strong>
                      {z.id === 194
                        ? "≈ 16"
                        : z.warehouse!.capacity * (z.id < 206 ? 4 : 1)}{" "}
                      capacity
                    </strong>
                  </span>
                </Link>
              ))}
          </div>
          {w.material === 9 && (
            <p>
              Standard is estimated from four storage units holding four eggs
              each. The high-grade building holds 50.
            </p>
          )}
        </Block>
      )}
      {r && (
        <section className="fh-block">
          <div className="fh-flex">
            <h3>
              {town
                ? "Town growth"
                : feed
                  ? "Animals per refill"
                  : mine
                    ? "Mining output"
                    : "Upgrade effects"}
            </h3>
            <Level value={lv} set={set} rank={town} shared={id === 7} />
          </div>
          {town && (
            <>
              <Stats
                items={[
                  ["Residents", rank.residents],
                  ["Town radius", 15 + 2 * Math.floor(lv / 10) + " tiles"],
                  ["Books needed", Math.ceil(Math.max(0, lv - 30) / 5)],
                ]}
              />
              <p>
                Rank starts capped at 30. Each Town Building Textbook adds 5, up
                to 99.{" "}
                {lv > 30
                  ? "This rank needs at least " +
                    Math.ceil((lv - 30) / 5) +
                    " textbooks."
                  : ""}
              </p>
            </>
          )}
          {feed && (
            <>
              <Stats
                items={[
                  ["Spawns per Apple", uses],
                  ["Living animals", "3 at once"],
                  ["Refill", "1 Apple"],
                ]}
              />
              <p>
                Generation pauses while three linked animals are alive. Each
                successful spawn spends one use.
              </p>
              <div className="fh-milestones">
                {[1, 3, 10, 25, 50, 99].map((n) => (
                  <button
                    key={n}
                    className={n === lv ? "chosen" : ""}
                    onClick={() => set(n)}
                  >
                    <small>Lv. {n}</small>
                    <b>{value("Uses per reset", n)}</b>
                  </button>
                ))}
              </div>
            </>
          )}
          {r.ore && (
            <>
              <Stats
                items={[
                  ["Shared deposit", cap + " ore"],
                  [
                    "Per miner",
                    value("Per action") + " / " + value("Work time (s)") + "s",
                  ],
                  ["Refill", time(refill)],
                ]}
              />
              <div className="fh-flex">
                <h4>How many miners?</h4>
                {id === 46 && (
                  <button
                    className="fh-text"
                    onClick={() => set(lv === 51 ? 50 : 51)}
                  >
                    Compare Lv. {lv === 51 ? 50 : 51} →
                  </button>
                )}
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Miners</th>
                    <th>Time to empty</th>
                    <th>Ore / hour</th>
                    <th>Extra / hour</th>
                  </tr>
                </thead>
                <tbody>
                  {r.ore.map((o, i) => (
                    <tr key={i}>
                      <td>{o.workers}</td>
                      <td>{time(o.emptySeconds)}</td>
                      <td>
                        <b>{o.perHour.toFixed(1)}</b>
                      </td>
                      <td>
                        {i
                          ? "+" + (o.perHour - r.ore![i - 1].perHour).toFixed(1)
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {id === 46 && (
                <p className="fh-callout">
                  At level 51, one miner empties 42 ore in 6m 39s. Two miners at
                  level 50 take 7m.
                </p>
              )}
              <small>
                Estimated over repeated cycles. Assumes uninterrupted work with
                no hauling or travel time.
              </small>
            </>
          )}
          {effects.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Effect</th>
                  <th>Lv. {lv}</th>
                  <th>{next ? "Lv. " + (lv + 1) : "Maximum"}</th>
                  <th>Next change</th>
                </tr>
              </thead>
              <tbody>
                {effects.map(({ name, read, format }, i) => {
                  const current = read(r);
                  const following = next ? read(next) : undefined;
                  const displayed = (value: number | undefined) =>
                    value === undefined ? "—" : format(value);
                  const change = rows.slice(lv).find(
                    (row) => displayed(read(row)) !== displayed(current),
                  );
                  return (
                    <tr key={i}>
                      <td>{name}</td>
                      <td>{displayed(current)}</td>
                      <td>
                        <b>{displayed(following)}</b>
                      </td>
                      <td>{change ? "Lv. " + change.level : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {a.effects.some((t) => t.name.startsWith("Nearby")) && (
            <small>Nearby bonuses apply to eligible facilities in range.</small>
          )}
        </section>
      )}
      {a.recipes.length > 0 && (
        <Block
          title={
            "Recipes · " +
            a.recipes.filter((z) => z.level <= lv).length +
            " of " +
            a.recipes.length +
            " meet this level"
          }
        >
          <div className="fh-flex">
            <input
              placeholder="Find recipe"
              value={recipe}
              onChange={(e) => setRecipe(e.target.value)}
            />
            <input
              aria-label="Intelligence"
              type="number"
              min="0"
              placeholder="Worker INT"
              value={int}
              onChange={(e) => setInt(e.target.value)}
            />
          </div>
          <div className="fh-scroll">
            <table>
              <thead>
                <tr>
                  <th>Recipe</th>
                  <th>Level</th>
                  <th>INT</th>
                </tr>
              </thead>
              <tbody>
                {recipes.map((z, i) => (
                  <tr key={i}>
                    <td>{z.name}</td>
                    <td>
                      {z.level <= lv ? "✓ " : ""}
                      {z.level}
                    </td>
                    <td>{z.INT}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!recipes.length && <p>No matching recipes.</p>}
          </div>
          <small>Other discovery conditions can apply.</small>
        </Block>
      )}
      {id === 201 ? <TradingPost /> : !town && <Learn a={a} />}
      {next && (r.nextMaterials || th) && (
        <Block
          title={
            (town ? "Rank" : "Level") +
            " " +
            lv +
            " → " +
            (lv + 1) +
            " · " +
            time(
              Math.round(
                (town ? data.ranks[lv + 1].seconds : r.nextBaseSeconds!) *
                  (1 - options.timeDiscount),
              ),
            )
          }
        >
          {th ? (
            <Qty
              costs={{
                Grass: th.materials.grass,
                Wood: th.materials.wood,
                Food: th.materials.food,
                Ore: th.materials.ore,
                "Mystic Ore": th.materials.mystic,
                ...Object.fromEntries(
                  [...th.items, th.copperCoin].map((x) => [x.name, x.qty]),
                ),
              }}
            />
          ) : (
            <>
              <Qty
                costs={r.nextMaterials!}
                discount={options.resourceDiscount}
              />
              <Qty costs={r.nextItems!} />
            </>
          )}
        </Block>
      )}
      {id !== 196 && id !== 201 && Object.keys(a.buildMin).length > 0 && (
        <Block title="Base construction materials">
          <Qty costs={a.buildMin as Costs} />
        </Block>
      )}
      {a.itemPool.length > 0 && <PossibleItems pool={a.itemPool} />}
      {id !== 196 && a.static.length > 0 && (
        <Block title="Base stats">
          {a.static.map((z, i) => (
            <p key={i}>
              {z.name} · {z.base}
            </p>
          ))}
        </Block>
      )}
    </>
  );
}

function cardFacts(a: Entry, lv: number): [string, string][] {
  const row = levels[a.id]?.[lv - 1],
    get = (n: string) =>
      row?.values[a.effects.findIndex((z) => z.name === n)] ??
      a.static.find((z) => z.name === n)?.base;
  if (a.id === 7)
    return [
      ["Port locations", a.mapLevels.map((n) => "Lv. " + n).join(" and ")],
      ["Visit duration", time(get("Visit duration (s)"))],
      ["Food per visit", String(get("Work cost"))],
    ];
  if ([30, 31, 32].includes(a.id)) {
    const bonus = a.effects.find(
      (z) => z.name.startsWith("Nearby") && !z.name.includes("Love"),
    )!;
    return [
      ["Territory radius", a.range + " tiles"],
      ["Lookout", a.id === 30 ? "No slot" : "1 ally · night shift"],
      [bonus.name.replace(" (%)", ""), get(bonus.name) + "%"],
      ["Nearby Love EXP", get("Nearby Love EXP (%)") + "%"],
      ["Research", "Rank " + a.research[0].bestRank + " + items"],
    ];
  }
  const research = a.research[0];
  if (a.id === 17)
    return [
      ["Extra Town Halls", "Areas 20, 41, 52, 75"],
      ["Residents", String(data.ranks[lv].residents)],
      ["Town radius", 15 + 2 * Math.floor(lv / 10) + " tiles"],
    ];
  if (a.id === 90)
    return [
      ["Spawns per Apple", String(get("Uses per reset"))],
      ["Living animals", "3 at once"],
      ["Unlock", "Rank 2 + Ranch"],
    ];
  if (row?.ore)
    return [
      ["Shared deposit", get("Deposit / capacity") + " ore"],
      ["One miner", get("Per action") + " ore / " + get("Work time (s)") + "s"],
      ["Refill after depletion", time(get("Refill time (s)"))],
    ];
  if (a.warehouse)
    return [
      [
        "Storage",
        a.id === 194
          ? "≈ 16 eggs"
          : String(a.warehouse.capacity * (a.id < 206 ? 4 : 1)) +
            (a.id === 214 ? " eggs" : " units"),
      ],
      ["Upgrade effect", "Durability only"],
      ["HP", String(get("HP"))],
    ];
  if (a.id === 74)
    return [
      ["Tutorial reward", "1 outdoor lab"],
      ["Research", "5 more labs"],
      ["Alternative", "Research Lab plot"],
    ];
  if (a.id === 108)
    return [
      ["Included in", "Research Lab plot"],
      ["Resident", "Researcher"],
      ["Outdoor lab needed", "No"],
    ];
  if (a.id === 191)
    return [
      ["Survey rewards", "3 surveys × 2"],
      ["Area Lv. 5100", "+1 stone"],
      ["Known supply", "7 stones"],
    ];
  if (a.id === ENERGY_MINE_ID) {
    const interval = energyIntervals.get(lv);
    return energyMineTiming.map<[string, string]>(({ name, units }) => [
      name,
      interval === undefined ? "—" : formatEnergyTime(interval * units),
    ]);
  }
  if (a.recipes.length) {
    const next = a.recipes.find((t) => t.level > lv);
    return [
      [
        "Recipes at this level",
        a.recipes.filter((t) => t.level <= lv).length +
          " / " +
          a.recipes.length,
      ],
      ["Next recipe level", next ? "Lv. " + next.level : "All levels met"],
      ["Also required", "Worker INT"],
    ];
  }
  if (a.id === 156)
    return [
      ["First Crib", "3 Town Halls + marriage"],
      ["First child", "200% Affection"],
      ["Second child", "300% Affection"],
    ];
  if (a.id === 189)
    return [
      ["Tutorial", "Place a Crib"],
      ["Growth time", "24–48 hours"],
      ["Depends on", "Child rank"],
    ];
  if (a.id === 196)
    return [
      ["Map location", "Area Lv. 120"],
      ["Per floor", "2 chests"],
      ["End chest", "1–3 Copper Coins"],
    ];
  if (a.id === 239)
    return [
      ["Tutorial", "First child born"],
      ["Next unlock", "Resource Center"],
    ];
  if (a.id === 201)
    return [
      ["Map location", "Area Lv. 40"],
      ["Trades", String(trades.length)],
      ["Per trade", "1 Copper Coin"],
    ];
  const facts: [string, string][] = [];
  if ([42, 43].includes(a.id))
    facts.push(["Replenish with", a.id === 42 ? "Farm Produce" : "Nuts"]);
  if (a.id === 44) facts.push(["Unlocks", "Monster Feed tutorial"]);
  for (const z of [...a.effects, ...a.static]
    .filter((x) => x.name !== "HP")
    .sort(
      (x, y) =>
        Number(y.name.startsWith("Nearby")) -
        Number(x.name.startsWith("Nearby")),
    )) {
    facts.push([
      z.name.replace(" (%)", ""),
      String(get(z.name)) + (z.name.includes("(%)") ? "%" : ""),
    ]);
  }
  if (a.itemPool.length)
    facts.push(["Possible items", String(a.itemPool.length)]);
  if (a.mapLevels.length || a.mapUnlock)
    facts.push([
      "Map location",
      "Area Lv. " + (a.mapLevels.join(", ") || a.mapUnlock),
    ]);
  if (research)
    facts.push([
      "Research",
      research.bestRank
        ? "Rank " + research.bestRank + " + items"
        : research.discovery === "initial"
          ? "From the start"
          : research.discovery === "tutorial"
            ? "Tutorial"
            : "Unlock unconfirmed",
    ]);
  if (get("HP")) facts.push(["HP", String(get("HP"))]);
  if (a.range) facts.push(["Range", a.range + " tiles"]);
  return facts.slice(0, 3);
}
function Upgrade({ a, lv, options }: { a: Entry; lv: number; options: Props }) {
  const row = levels[a.id]?.[lv - 1],
    town = a.id === 17;
  if (!row || lv >= 99 || (!town && !row.nextMaterials)) return null;
  const th = town
    ? getTownHallUpgradeCosts(
        FACILITIES.find((f) => f.id === 17)!,
        lv,
        options.resourceDiscount,
      )
    : null;
  const amounts = th
    ? [
        th.materials.grass,
        th.materials.wood,
        th.materials.food,
        th.materials.ore,
        th.materials.mystic,
      ]
    : ["Grass", "Wood", "Food", "Ore", "Mystic Ore"].map((k) =>
        Math.round(
          (row.nextMaterials?.[k] || 0) * (1 - options.resourceDiscount),
        ),
      );
  const items = th
    ? [...th.items, th.copperCoin]
    : Object.entries(row.nextItems || {}).map(([name, qty]) => ({ name, qty }));
  const seconds = Math.round(
    (town ? data.ranks[lv + 1].seconds : row.nextBaseSeconds!) *
      (1 - options.timeDiscount),
  );
  return (
    <div className="fg-cost">
      <div>
        <span>
          Upgrade {lv} → {lv + 1}
        </span>
        <b>{time(seconds)}</b>
      </div>
      <div className="fg-items">
        {amounts.map((n, i) =>
          n > 0 ? (
            <span
              key={i}
              title={["Grass", "Wood", "Food", "Ore", "Mystic Ore"][i]}
            >
              <MaterialIcon id={i} size={19} />
              {n}
            </span>
          ) : null,
        )}
        {items.map((i) => {
          const src = getItemIcon(i.name);
          return (
            <span key={i.name} title={i.name}>
              {src ? (
                <img src={src} width={19} height={19} alt={i.name} />
              ) : (
                i.name
              )}{" "}
              ×{i.qty}
            </span>
          );
        })}
      </div>
    </div>
  );
}
function Tile({
  a,
  lv,
  set,
  options,
  open,
}: {
  a: Entry;
  lv: number;
  set: (n: number) => void;
  options: Props;
  open: () => void;
}) {
  const unavailable = dataOnlyFacility(a.id),
    rows = levels[a.id],
    facts = unavailable ? [] : cardFacts(a, lv),
    text = unavailable ? DATA_ONLY_NOTE : tips[a.id] || a.summary;
  const caption: Record<number, string> = {
    7: "Locations & shared upgrades",
    30: "Territory & research",
    31: "Night duty & eligible jobs",
    32: "Night duty & eligible jobs",
    17: "Area rewards & town growth",
    196: "Search the drop table",
    156: "Unlocks & children",
    189: "Unlock & growth times",
    90: "Refills & research",
    46: "Compare 1–3 miners",
    45: "Compare 1–3 miners",
    74: "Research requirements",
    194: "Compare storage grades",
    214: "Compare storage grades",
  };
  return (
    <Card id={"facility-" + a.id} className="fg-tile">
      <button className="fg-art" onClick={open} aria-label={"Open " + name(a)}>
        <Art a={a} />
        <TileSize size={a.size} />
      </button>
      <div className="fg-content">
        <div className="fg-name">
          <h2>
            <button onClick={open}>{name(a)}</button>
          </h2>
          <small>{groups[a.tab]}</small>
        </div>
        {unavailable ? (
          <Badge variant="secondary" className="mt-2 self-start">{DATA_ONLY_LABEL}</Badge>
        ) : rows ? (
          <Level value={lv} set={set} rank={a.id === 17} shared={a.id === 7} />
        ) : (
          <div className="fg-fixed">No level upgrades</div>
        )}
        <dl>
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>
                {k === "Replenish with" && getItemIcon(v) ? (
                  <img
                    src={getItemIcon(v)}
                    alt={v}
                    title={v}
                    width={26}
                    height={26}
                    className="inline-block"
                  />
                ) : (
                  v
                )}
              </dd>
            </div>
          ))}
        </dl>
        {(!rows || facts.length < 2) && text && (
          <FacilityDescription id={a.id} text={text} />
        )}
        {!unavailable && <Upgrade a={a} lv={lv} options={options} />}
        {lv === 99 && rows && <p>Maximum level reached</p>}
      </div>
      <button className="fg-open" onClick={open}>
        {caption[a.id] ||
          (a.recipes.length
            ? "Browse recipes"
            : a.warehouse
              ? "Compare storage grades"
              : "View details")}
        <ChevronRight size={15} />
      </button>
    </Card>
  );
}
export default function FacilityHub(props: Props) {
  const searchString = useSearch(),
    params = new URLSearchParams(searchString),
    [, go] = useLocation();
  const [query, search] = useState(params.get("search") || ""),
    [filter, setFilter] = useState(params.get("facilityTab") || "all");
  const [selected, setSelected] = useState<Record<number, number>>({});
  const get = (id: number) => selected[id] ?? (id === 46 ? 50 : 1);
  const change = (id: number) => (n: number) =>
    setSelected((prev) => ({ ...prev, [id]: n }));
  const detail = facilities.find(
    (a) => String(a.id) === facilityId(params.get("detail")),
  );
  const focus = facilityId(params.get("id"));
  useEffect(() => {
    if (focus)
      document
        .getElementById("facility-" + focus)
        ?.scrollIntoView({ block: "start" });
  }, [focus]);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const entries = facilities.filter((a) => {
    const dataOnly = dataOnlyFacility(a.id);
    const cat =
      filter === "all" ||
      filter === a.tab ||
      (filter === "storage" && a.warehouse) ||
      (filter === "recipes" && a.recipes.length) ||
      (filter === "research" && a.research.some((r) => r.discovery !== "unresolved"));
    if (!cat) return false;
    const corpus = [
      name(a),
      a.name,
      a.alias,
      dataOnly ? DATA_ONLY_LABEL : "",
      hint(a),
      a.id === 7
        ? portAreas.map((n) => "Area Lv. " + n + " Lv " + n).join(" ")
        : "",
      [30, 31, 32].includes(a.id) ? "territory expansion" : "",
      [31, 32].includes(a.id) ? "lookout night shift" : "",
      a.recipes.map((z) => z.name),
      dataOnly ? [] : a.itemPool.map((z) => z.name),
      a.effects.map((z) => z.name),
      a.research.map((z) => z.name + " " + z.requirements.join(" ")),
      a.id === 17 ? "townhall" : "",
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((t) => corpus.includes(t));
  });
  const close = () => go("/facilities", { replace: true });
  return (
    <main className="fh fg-page">
      <div className="fg-top">
        <h1>
          <ToolIdentityArtwork artworkKey="/houses/facilities" />
          Facilities
        </h1>
        <Link href="/houses">
          <ToolIdentityArtwork artworkKey="/houses/plots" />
          Houses &amp; Plots <ChevronRight size={15} />
        </Link>
      </div>
      <div className="fg-modifiers">{props.modifiers}</div>
      <div className="fh-search">
        <Search size={16} />
        <input
          aria-label="Search facilities"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Search facilities, items, recipes or stats"
        />
        {query && (
          <button aria-label="Clear search" onClick={() => search("")}>
            <X size={15} />
          </button>
        )}
      </div>
      <div className="fg-tabs">
        {Object.entries(groups).map(([k, v]) => (
          <button
            key={k}
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
          >
            {v}
          </button>
        ))}
        <small>{entries.length} results</small>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((a) => (
          <Tile
            key={a.id}
            a={a}
            options={props}
            lv={get(a.id)}
            set={change(a.id)}
            open={() => go(path(a.id))}
          />
        ))}
      </div>
      {!entries.length && (
        <div className="py-10 text-center">
          No matching facilities.{" "}
          <button
            className="fh-text"
            onClick={() => {
              search("");
              setFilter("all");
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      <Dialog
        open={!!detail}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        {detail && (
          <DialogContent
            key={detail.id}
            className="fg-modal sm:max-w-3xl p-0 block"
            aria-describedby={undefined}
          >
            <DialogTitle className="sr-only">{name(detail)}</DialogTitle>
            <div
              className="fh fg-inside"
              onScroll={(e) => {
                const panel = e.currentTarget;
                panel.toggleAttribute("data-scrolled", panel.scrollTop > 55);
              }}
              role="region"
              aria-label={name(detail) + " details"}
            >
              <div className="fh-scroll-heading" aria-hidden="true">
                <div>{name(detail)}</div>
              </div>
              <Detail
                a={detail}
                options={props}
                lv={get(detail.id)}
                set={change(detail.id)}
              />
            </div>
          </DialogContent>
        )}
      </Dialog>
    </main>
  );
}
