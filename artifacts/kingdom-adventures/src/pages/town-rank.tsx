import { type FormEvent, useRef, useState } from "react";
import { Users } from "lucide-react";
import { PageHeader } from "@/components/ka/page-header";
import { ToolHelp } from "@/components/ka/tool-help";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FACILITIES } from "@/game-data/facilities";
import { getTownHallUpgradeCosts } from "@/game-data/town-hall-upgrade";
import { caveForTerrain } from "@/lib/cave-lookup";
import { getFacilityIcon, getItemIcon } from "@/lib/equipment-icons";
import { useProfileValuables } from "@/lib/player-profile";
import { cn } from "@/lib/utils";

const townHall = FACILITIES.find((facility) => facility.id === 17);
const townHallIcon = getFacilityIcon(townHall?.id);
const upgradeIcon = "/icons/miscellaneous/skill-rate-up.png";
// The material sprites have more transparent padding than the item sprites.
const materialDisplay = {
  grass: { name: "Grass", iconSize: 32 },
  wood: { name: "Wood", iconSize: 32 },
  food: { name: "Food", iconSize: 32 },
  ore: { name: "Ore", iconSize: 36 },
  mystic: { name: "Mystic Ore", iconSize: 34 },
} as const;

// ── Data (from KA GameData - Rank.csv) ────────────────────────────────────────
// Columns used: rank, exp, rankupTimeSeconds, maxResidents,
//   staminaPumpCapacity, staminaCapacity, maxDangeons, maxEnemies,
//   maxDangeonsEnemies, maxWarehouseNums (the building limit is the same for each type)
// "exp" = XP required to trigger the Town Hall upgrade to this rank
// "rankupTimeSeconds" = upgrade time to reach this rank from the previous one
// ─────────────────────────────────────────────────────────────────────────────

export interface RankEntry {
  rank:          number;
  exp:           number;  // XP needed to unlock upgrade
  upgradeTime:   number;  // seconds
  maxResidents:  number;
  staminaPump:   number;
  staminaCap:    number;
  maxDungeons:   number;
  maxEnemies:    number;
  maxDungeonCap: number;  // enemies per dungeon
  maxStorehousesPerType: number;
}

// Compact: [rank, exp, upgradeTimeSec, maxRes, pump, stamCap, dungeons, enemies, dungCap, storehousesPerType]
const RAW: [number,number,number,number,number,number,number,number,number,number][] = [
  [  0,       0,      0,   3, 10, 50,  1,  3, 1,  4],
  [  1,       0,      5,   4, 10, 50,  1,  5, 1,  8],
  [  2,      48,    120,   5, 12, 52,  1,  5, 1,  8],
  [  3,     220,    300,   6, 14, 54,  1,  6, 1,  8],
  [  4,     348,    420,   7, 16, 56,  1,  6, 1,  8],
  [  5,     572,    600,   8, 18, 58,  1,  6, 1, 12],
  [  6,     948,    900,   9, 20, 60,  1,  7, 1, 12],
  [  7,    1540,   1200,  10, 22, 62,  1,  7, 1, 12],
  [  8,    2428,   1800,  11, 24, 64,  1,  8, 1, 12],
  [  9,    3700,   2700,  12, 26, 66,  1,  8, 1, 12],
  [ 10,    5500,   3600,  13, 28, 68,  1,  8, 1, 16],
  [ 11,    5800,   7200,  14, 30, 70,  2,  9, 2, 16],
  [ 12,    6100,  10800,  15, 32, 72,  2,  9, 2, 16],
  [ 13,    6400,  14400,  16, 34, 74,  2, 10, 2, 16],
  [ 14,    6700,  18000,  17, 36, 76,  2, 10, 2, 16],
  [ 15,    7000,  21600,  18, 38, 78,  2, 10, 2, 20],
  [ 16,    7300,  25200,  19, 40, 80,  2, 11, 2, 20],
  [ 17,    7600,  28800,  20, 42, 82,  2, 11, 2, 20],
  [ 18,    7900,  32400,  21, 44, 84,  2, 11, 2, 20],
  [ 19,    8200,  36000,  22, 46, 86,  2, 12, 2, 20],
  [ 20,    8500,  39600,  23, 48, 88,  2, 12, 2, 24],
  [ 21,    9000,  43200,  24, 50, 90,  2, 13, 2, 24],
  [ 22,    9500,  46800,  25, 52, 92,  2, 13, 2, 24],
  [ 23,   10000,  50400,  26, 54, 94,  2, 13, 2, 24],
  [ 24,   10500,  54000,  27, 56, 96,  2, 14, 2, 24],
  [ 25,   11000,  57600,  28, 58, 98,  2, 14, 2, 28],
  [ 26,   11500,  61200,  29, 60,100,  2, 15, 3, 28],
  [ 27,   12000,  64800,  30, 62,102,  2, 15, 3, 28],
  [ 28,   12500,  68400,  31, 64,104,  2, 15, 3, 28],
  [ 29,   13000,  72000,  32, 66,106,  2, 16, 3, 28],
  [ 30,   13500,  75600,  33, 68,108,  2, 16, 3, 32],
  [ 31,   14000,  79200,  34, 70,110,  3, 16, 3, 32],
  [ 32,   14500,  82800,  35, 72,112,  3, 17, 3, 32],
  [ 33,   15000,  86400,  36, 74,114,  3, 17, 3, 32],
  [ 34,   15500,  90000,  37, 76,116,  3, 18, 3, 32],
  [ 35,   16000,  93600,  38, 78,118,  3, 18, 3, 36],
  [ 36,   16500,  97200,  39, 80,120,  3, 18, 3, 36],
  [ 37,   17000, 100800,  40, 82,122,  3, 19, 3, 36],
  [ 38,   17500, 104400,  41, 84,124,  3, 19, 3, 36],
  [ 39,   18000, 108000,  42, 86,126,  3, 20, 3, 36],
  [ 40,   18500, 111600,  43, 88,128,  3, 20, 3, 40],
  [ 41,   19000, 115200,  44, 90,130,  3, 20, 3, 40],
  [ 42,   19500, 118800,  45, 92,132,  3, 21, 4, 40],
  [ 43,   20000, 122400,  46, 94,134,  3, 21, 4, 40],
  [ 44,   20500, 126000,  47, 96,136,  3, 21, 4, 40],
  [ 45,   21000, 129600,  48, 98,138,  3, 22, 4, 44],
  [ 46,   21500, 133200,  49,100,140,  3, 22, 4, 44],
  [ 47,   22000, 136800,  50,102,142,  3, 23, 4, 44],
  [ 48,   22500, 140400,  51,104,144,  3, 23, 4, 44],
  [ 49,   23000, 144000,  52,106,146,  3, 23, 4, 44],
  [ 50,   24000, 147600,  53,108,148,  3, 24, 4, 48],
  [ 51,   25000, 151200,  54,110,150,  4, 24, 4, 48],
  [ 52,   26000, 154800,  55,112,152,  4, 25, 4, 48],
  [ 53,   27000, 158400,  56,114,154,  4, 25, 4, 48],
  [ 54,   28000, 162000,  57,116,156,  4, 25, 4, 48],
  [ 55,   29000, 165600,  58,118,158,  4, 26, 4, 52],
  [ 56,   30000, 169200,  59,120,160,  4, 26, 4, 52],
  [ 57,   31000, 172800,  60,122,162,  4, 26, 4, 52],
  [ 58,   32000, 180000,  61,124,164,  4, 27, 5, 52],
  [ 59,   33000, 187200,  62,126,166,  4, 27, 5, 52],
  [ 60,   34000, 194400,  63,128,168,  4, 28, 5, 56],
  [ 61,   35000, 201600,  64,130,170,  4, 28, 5, 56],
  [ 62,   36000, 208800,  65,132,172,  4, 28, 5, 56],
  [ 63,   37000, 216000,  66,134,174,  4, 29, 5, 56],
  [ 64,   38000, 223200,  67,136,176,  4, 29, 5, 56],
  [ 65,   39000, 230400,  68,138,178,  4, 30, 5, 60],
  [ 66,   40000, 237600,  69,140,180,  4, 30, 5, 60],
  [ 67,   41000, 244800,  70,142,182,  4, 30, 5, 60],
  [ 68,   42000, 252000,  71,144,184,  4, 31, 5, 60],
  [ 69,   43000, 259200,  72,146,186,  4, 31, 5, 60],
  [ 70,   44000, 259200,  73,148,188,  4, 31, 5, 64],
  [ 71,   45000, 280800,  74,150,190,  5, 32, 5, 64],
  [ 72,   46000, 302400,  75,152,192,  5, 32, 5, 64],
  [ 73,   47000, 324000,  76,154,194,  5, 33, 6, 64],
  [ 74,   48000, 345600,  77,156,196,  5, 33, 6, 64],
  [ 75,   49000, 367200,  78,158,198,  5, 33, 6, 68],
  [ 76,   50000, 388800,  79,160,200,  5, 34, 6, 68],
  [ 77,   51000, 410400,  80,162,202,  5, 34, 6, 68],
  [ 78,   52000, 432000,  81,164,204,  5, 35, 6, 68],
  [ 79,   53000, 453600,  82,166,206,  5, 35, 6, 68],
  [ 80,   55000, 475200,  83,168,208,  5, 35, 6, 72],
  [ 81,   57000, 496800,  84,170,210,  6, 36, 6, 72],
  [ 82,   59000, 518400,  85,172,212,  6, 36, 6, 72],
  [ 83,   61000, 540000,  86,174,214,  6, 36, 6, 72],
  [ 84,   63000, 561600,  87,176,216,  6, 37, 6, 72],
  [ 85,   65000, 583200,  88,178,218,  6, 37, 6, 76],
  [ 86,   67000, 604800,  89,180,220,  6, 38, 6, 76],
  [ 87,   69000, 626400,  90,182,222,  6, 38, 6, 76],
  [ 88,   71000, 648000,  91,184,224,  6, 38, 6, 76],
  [ 89,   73000, 669600,  92,186,226,  6, 39, 7, 76],
  [ 90,   80000, 691200,  93,188,228,  6, 39, 7, 80],
  [ 91,   85000, 712800,  94,190,230,  7, 40, 7, 80],
  [ 92,   90000, 734400,  95,192,232,  7, 40, 7, 80],
  [ 93,   95000, 756000,  96,194,234,  7, 40, 7, 80],
  [ 94,  100000, 777600,  97,196,236,  8, 41, 7, 80],
  [ 95,  105000, 799200,  98,198,238,  8, 41, 7, 84],
  [ 96,  110000, 820800,  99,200,240,  8, 41, 7, 84],
  [ 97,  115000, 842400, 100,202,242,  9, 42, 7, 84],
  [ 98,  120000, 864000, 105,204,244,  9, 42, 7, 84],
  [ 99,  125000, 885600, 110,206,246, 10, 43, 7, 84],
  [100,  150000, 907200, 120,208,248, 10, 43, 7, 88],
];

export const RANKS: RankEntry[] = RAW.map(r => ({
  rank:          r[0],
  exp:           r[1],
  upgradeTime:   r[2],
  maxResidents:  r[3],
  staminaPump:   r[4],
  staminaCap:    r[5],
  maxDungeons:   r[6],
  maxEnemies:    r[7],
  maxDungeonCap: r[8],
  maxStorehousesPerType: r[9],
}));

export function getTownRankStaminaPumpCapacity(rank: number): number {
  const safeRank = Math.min(100, Math.max(0, Math.floor(rank)));
  return RANKS[safeRank]?.staminaPump ?? 0;
}

export function getTownRankStaminaCapacity(rank: number): number {
  const safeRank = Math.min(100, Math.max(0, Math.floor(rank)));
  return RANKS[safeRank]?.staminaCap ?? 0;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtTime(s: number): string {
  if (s <= 0) return "—";
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  if (h < 24) return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh > 0 ? `${d}d ${rh}h` : `${d}d`;
}

type RankMetric = Exclude<keyof RankEntry, "rank">;

interface RankColumn {
  label: string;
  icon?: string;
  metrics: { field: RankMetric; suffix?: string }[];
}

const columns: RankColumn[] = [
  {
    label: "Upgrade",
    icon: upgradeIcon,
    metrics: [{ field: "exp", suffix: "XP" }, { field: "upgradeTime" }],
  },
  { label: "Residents", metrics: [{ field: "maxResidents" }] },
  {
    label: "Energy",
    icon: "/website_icons/items/item_006.png",
    metrics: [{ field: "staminaPump", suffix: "Full pump" }, { field: "staminaCap", suffix: "Energy bar max" }],
  },
  {
    label: "Max caves",
    icon: caveForTerrain(1)?.icon,
    metrics: [{ field: "maxDungeons" }],
  },
  { label: "Map monster limit", metrics: [{ field: "maxEnemies" }] },
  { label: "Max monsters per cave", metrics: [{ field: "maxDungeonCap" }] },
  {
    label: "Storehouses per type",
    icon: "/website_icons/facilities_assembled/facility_035.png",
    metrics: [{ field: "maxStorehousesPerType" }],
  },
];

function RankColumnLabel({ column }: { column: RankColumn }) {
  return (
    <>
      {column.icon && <img src={column.icon} alt="" width={24} height={24} className="size-6 shrink-0 object-contain [image-rendering:pixelated]" loading="lazy" />}
      {column.label === "Residents" && <Users aria-hidden="true" className="size-5 shrink-0" />}
      <span>{column.label}</span>
    </>
  );
}

function RankValues({ entry, column, compact }: { entry: RankEntry; column: RankColumn; compact: boolean }) {
  const previous = RANKS[entry.rank - 1];

  return column.metrics.map(({ field, suffix }) => {
    const value = entry[field];
    const increased = previous && field !== "exp" && field !== "upgradeTime" && value > previous[field];

    return (
      <div key={field} className="tabular-nums">
        <span className={cn("font-semibold", increased && "text-amber-800 dark:text-amber-300")}>
          {field === "upgradeTime" ? fmtTime(value) : value.toLocaleString()}
        </span>
        {suffix && <span className={cn("ml-1 text-muted-foreground", compact ? "text-[11px]" : "text-xs")}>{suffix}</span>}
        {increased && <span className="sr-only"> (increased)</span>}
      </div>
    );
  });
}

const phoneRangeSize = 5;
const phoneRanges = Array.from({ length: 100 / phoneRangeSize }, (_, index) => ({
  start: index * phoneRangeSize,
  end: index === 100 / phoneRangeSize - 1 ? 100 : (index + 1) * phoneRangeSize - 1,
}));
const phoneTownColumns = columns.slice(0, 3);
const phoneLimitColumns = columns.slice(3);

function RankReferenceTable({ label, entries, metrics, currentRank, compact = false }: {
  label: string;
  entries: RankEntry[];
  metrics: RankColumn[];
  currentRank: RankEntry | undefined;
  compact?: boolean;
}) {
  const headerClass = compact ? "h-auto px-1.5 py-2 align-top text-[11px] leading-tight" : "px-2 py-2 align-top text-xs";
  return (
    <table aria-label={label} className={cn("w-full table-fixed", compact ? "text-xs" : "text-sm")}>
      <TableHeader className="bg-muted/40">
        <TableRow>
          <TableHead scope="col" className={cn(headerClass, compact ? "w-[13%]" : "w-[7%]")}>Rank</TableHead>
          {metrics.map((column) => (
            <TableHead key={column.label} scope="col" className={cn(
              headerClass,
              column.label === "Energy" && (compact ? "w-[37%]" : "w-[18%]"),
              compact && column.label === "Max caves" && "w-[15%]",
              compact && column.label === "Storehouses per type" && "w-[28%]",
            )}>
              {compact ? column.label : <span className="flex flex-col items-start gap-1"><RankColumnLabel column={column} /></span>}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => (
          <TableRow
            key={entry.rank}
            data-rank={entry.rank}
            tabIndex={-1}
            aria-current={entry === currentRank || undefined}
            className={cn("focus-visible:outline focus-visible:outline-ring", entry === currentRank && "bg-primary/10 hover:bg-primary/10")}
          >
            <th scope="row" className={cn("text-left align-top font-semibold tabular-nums", compact ? "px-1.5 py-2" : "p-2")}>{entry.rank}</th>
            {metrics.map((column) => (
              <TableCell key={column.label} className={cn("align-top", compact && "px-1.5")}>
                <RankValues entry={entry} column={column} compact={compact} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </table>
  );
}

function UpgradeCostEntries({ entries, className }: { entries: { name: string; qty: number; iconSize?: number }[]; className?: string }) {
  return (
    <ul className={cn("grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-x-2 gap-y-1.5", className)}>
      {entries.filter(({ qty }) => qty > 0).map(({ name, qty, iconSize = 24 }) => {
        const icon = getItemIcon(name);
        return (
          <li key={name} className="flex min-w-0 items-center gap-1.5">
            {icon && (
              <span className="flex h-7 w-[26px] shrink-0 items-center justify-center">
                <img src={icon} width={iconSize} height={iconSize} alt="" className="max-w-none shrink-0 object-contain" />
              </span>
            )}
            <span className="flex min-w-0 flex-col leading-tight">
              <strong className="text-sm tabular-nums">{qty.toLocaleString()}</strong>
              <span className="text-[11px] text-muted-foreground">{name}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default function TownRankPage() {
  const [myRank, setMyRank] = useState("");
  const [phoneRangeIndex, setPhoneRangeIndex] = useState(0);
  const [valuables] = useProfileValuables();
  const referenceRef = useRef<HTMLElement>(null);
  const desktopTableRef = useRef<HTMLDivElement>(null);
  const rankNumber = Number(myRank);
  const currentRank = myRank !== "" && Number.isInteger(rankNumber) ? RANKS[rankNumber] : undefined;
  const upgradeFrom = myRank === "" ? RANKS[0] : currentRank;
  const nextRank = upgradeFrom ? RANKS[upgradeFrom.rank + 1] : undefined;
  const resourceDiscount = Math.min(6, valuables.craftsman ?? 0) * 0.05;
  const costs = townHall && upgradeFrom && nextRank ? getTownHallUpgradeCosts(townHall, upgradeFrom.rank, resourceDiscount) : undefined;
  const phoneRange = phoneRanges[phoneRangeIndex];
  const phoneEntries = RANKS.slice(phoneRange.start, phoneRange.end + 1);

  function jumpToRank(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentRank) return;

    setPhoneRangeIndex(Math.min(phoneRanges.length - 1, Math.floor(currentRank.rank / phoneRangeSize)));
    const row = desktopTableRef.current?.querySelector<HTMLElement>(`[data-rank="${currentRank.rank}"]`);
    const visibleRow = row && row.getClientRects().length > 0 ? row : null;
    const target = visibleRow ?? referenceRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: visibleRow ? "center" : "start" });
  }

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 space-y-4 px-4 py-6">
      <PageHeader
        artworkKey="miscellaneous-town-rank"
        title="Town Rank Progression"
        className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 space-y-0 rounded-xl border border-primary/15 bg-primary/10 p-4 sm:p-5 [&>div:first-child]:contents [&>div:first-child>div]:contents [&>div:first-child>div>span]:row-span-2 [&>div:first-child>div>span]:self-center [&>div:last-child]:col-start-2 [&_h1]:col-start-2 [&_h1]:self-end sm:[&_h1]:text-2xl [&_img]:size-12 sm:[&_img]:size-16"
      >
        <p>Look up upgrade requirements and town capacity by rank.</p>
      </PageHeader>

      <Card className="grid min-w-0 items-center gap-3 p-3 shadow-none md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:gap-4 md:p-4">
        <div className={cn("grid min-w-0 items-center gap-3", townHallIcon && "grid-cols-[auto_minmax(0,1fr)]")}>
          {townHallIcon && <img src={townHallIcon} alt="" width={124} height={146} className="h-auto w-[72px] object-contain sm:w-28 lg:w-[124px]" />}
          <div className="min-w-0 space-y-2">
            <h2 className="text-lg font-semibold">Town Hall</h2>
            <form onSubmit={jumpToRank} className="space-y-1">
              <Label htmlFor="town-rank-current" className="text-xs text-muted-foreground">My current rank</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="town-rank-current"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={RANKS.length - 1}
                  step={1}
                  value={myRank}
                  onChange={(event) => setMyRank(event.currentTarget.value)}
                  placeholder="0–100"
                  className="h-9 w-[4.5rem] tabular-nums"
                />
                <Button type="submit" variant="outline" size="sm" disabled={!currentRank}>Go to rank</Button>
              </div>
            </form>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm tabular-nums" aria-live="polite">
              {nextRank && upgradeFrom ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                    <img src={upgradeIcon} alt="" width={14} height={22} className="h-[18px] w-[14px] object-contain" />
                    Rank {upgradeFrom.rank} → {nextRank.rank}
                  </span>
                  <span className="text-muted-foreground">{nextRank.exp.toLocaleString()} XP · {fmtTime(nextRank.upgradeTime)}</span>
                </>
              ) : !currentRank ? <span className="text-muted-foreground">Enter a rank from 0 to 100.</span> : null}
            </div>
          </div>
        </div>
        <section aria-labelledby="town-hall-upgrade-cost" className="min-w-0 space-y-2 border-t pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="town-hall-upgrade-cost" className="text-sm font-semibold">Upgrade cost</h3>
            {costs && <UpgradeCostEntries entries={[costs.copperCoin]} className="shrink-0 grid-cols-1" />}
          </div>
          {costs ? (
            <>
              <div className="space-y-1">
                <h4 className="text-xs font-medium text-muted-foreground">Materials</h4>
                <UpgradeCostEntries entries={(Object.keys(materialDisplay) as (keyof typeof materialDisplay)[]).map((material) => ({ ...materialDisplay[material], qty: costs.materials[material] }))} />
              </div>
              <div className="space-y-1 border-t pt-1.5">
                <h4 className="text-xs font-medium text-muted-foreground">Items</h4>
                <UpgradeCostEntries entries={costs.items} />
              </div>
            </>
          ) : <p className="text-sm text-muted-foreground">{currentRank ? "Maximum rank reached." : "Choose a rank to see its upgrade cost."}</p>}
        </section>
      </Card>

      <ToolHelp title="How to read the limits">
        <p><strong>Full pump</strong> is how much energy the Town Hall pump holds for collection. <strong>Energy bar max</strong> is the regular limit on energy available to spend.</p>
        <p><strong>Max caves</strong> is how many regular caves can be on the map. <strong>Max monsters per cave</strong> is how many monsters can be active from one cave at a time. The <strong>map monster limit</strong> is the map-wide spawn threshold for regular monsters, including those spawned by caves.</p>
        <p><strong>Storehouses per type</strong> is the maximum number of storehouses of each type the town can place. Rank 10 allows 16 of each type. The Town Hall’s base storage starts at 25 units each for grass, wood, food, ore and mystic ore.</p>
      </ToolHelp>

      <section ref={referenceRef} aria-labelledby="town-rank-reference" tabIndex={-1} className="@container min-w-0 scroll-mt-20 focus-visible:outline focus-visible:outline-ring">
        <header className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="town-rank-reference" className="text-base font-semibold">Rank reference</h2>
          <p className="text-xs text-muted-foreground">Highlighted values increase at that rank</p>
        </header>

        <div ref={desktopTableRef} className="hidden rounded-lg border bg-card @min-[691px]:block">
          <RankReferenceTable label="Rank reference" entries={RANKS} metrics={columns} currentRank={currentRank} />
        </div>

        <div className="grid gap-3 @min-[691px]:hidden">
          <div className="flex items-center gap-2">
            <Label htmlFor="town-rank-range" className="text-xs">Ranks</Label>
            <select id="town-rank-range" value={phoneRangeIndex} onChange={(event) => setPhoneRangeIndex(Number(event.currentTarget.value))} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
              {phoneRanges.map(({ start, end }, index) => <option key={start} value={index}>{start}–{end}</option>)}
            </select>
          </div>
          <section aria-label="Upgrade and town capacity" className="space-y-1">
            <h3 className="text-xs font-medium text-muted-foreground">Upgrade and town capacity</h3>
            <div className="rounded-lg border bg-card">
              <RankReferenceTable label="Upgrade and town capacity" entries={phoneEntries} metrics={phoneTownColumns} currentRank={currentRank} compact />
            </div>
          </section>
          <section aria-label="Map and storehouse limits" className="space-y-1">
            <h3 className="text-xs font-medium text-muted-foreground">Map and storehouse limits</h3>
            <div className="rounded-lg border bg-card">
              <RankReferenceTable label="Map and storehouse limits" entries={phoneEntries} metrics={phoneLimitColumns} currentRank={currentRank} compact />
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}
