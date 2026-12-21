import { ProgressiveListMore } from "@/components/ui/progressive-list-more";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Diamond, Loader2, MapPin, Trophy } from "lucide-react";
import { Link, useLocation, useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CharacterPreviewCanvas } from "@/components/character-preview-canvas";
import RuntimeWorldRenderTestPage from "@/pages/runtime-world-render-test";
import { loadSharedReferenceData, localSharedData } from "@/lib/local-shared-data";
import { buildLocalAutomaticWeeklyConquestTimeline, resolveAutomaticWeeklyConquestTimelineForNow, type AutomaticWeeklyConquest } from "@/lib/weekly-conquest";
import { getEquipmentIcon, getItemIcon } from "@/lib/equipment-icons";
import { getMonsterSprite } from "@/lib/monster-sprites";
import { cn } from "@/lib/utils";
import {
  MINED_MONSTER_SUMMARY_MAP,
  NATIVE_MAP,
  mapTerrainCodeToType,
  mergeUniqueSpawns,
  parseTerrainMapCsv,
  readCommunitySightings,
  type CommunitySighting,
  type TerrainType,
} from "@/lib/monster-truth";
import fullTerrainCsv from "../data/full-terrain-map.csv?raw";

type MonsterSpawn = { area: string; level: number };
type Monster = { icon?: string; spawns: MonsterSpawn[] };
type WeeklyReward = { jobName: string; jobRank: string; diamonds: number; equipment: string };
type WeeklyConquest = { monsters: string[]; reward: WeeklyReward; monsterCounts?: Record<string, number>; updatedBy?: string; updatedAt?: number } | null;
type WeeklyMonsterEntry = { name: string; count?: number; monster?: Monster; sprite?: ReturnType<typeof getMonsterSprite>; spawns: MonsterSpawn[] };
type WeeklySharedData = { monsters: Record<string, Monster>; weeklyConquest: WeeklyConquest; equipIcons?: Record<string, string> };
type WeeklyMonsterStyle = { color: string; patternIndex: number };

const CONQUEST_CALENDAR_FUTURE_WEEKS = 12;
const CALENDAR_PAGE_SIZE = 16;
const CALENDAR_RANGES = [
  ["upcoming", "This week & upcoming"], ["past", "Past events"], ["all", "All Events"],
] as const;
const CALENDAR_CONTENT = [
  ["equipment", "Equipment"], ["jobs", "Jobs"], ["diamonds", "Diamonds"], ["spawns", "Spawns"],
] as const;
type CalendarRange = typeof CALENDAR_RANGES[number][0];
type CalendarContent = Record<typeof CALENDAR_CONTENT[number][0], boolean>;
const conquestDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

function formatCalendarRange(start: number, end: number) {
  return `${conquestDate.format(start)} – ${conquestDate.format(end)}`;
}

const FULL_TERRAIN_MAP = parseTerrainMapCsv(fullTerrainCsv);

const TERRAIN_COLORS: Record<TerrainType, string> = {
  grass: "#38761d",
  sand: "#e9ddb2",
  volcano: "#ea7b70",
  swamp: "#3e948b",
  rock: "#d9d9d9",
  snow: "#f3f3f3",
  ground: "#c89a00",
};

function hexToRgb(hex: string) {
  const normalized = hex.replace("#", "");
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0")).join("")}`;
}

function getRelativeLuminance(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  const channels = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function getReadableTextColor(background: string) {
  return getRelativeLuminance(background) > 0.46 ? "#0f172a" : "#ffffff";
}

function getPatternOverlayColor(background: string, alpha = 0.42) {
  const rgb = getRelativeLuminance(background) > 0.46 ? "15,23,42" : "255,255,255";
  return `rgba(${rgb},${alpha})`;
}

function desaturateHex(hex: string, mix = 0.92) {
  const { r, g, b } = hexToRgb(hex);
  const gray = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
  const mixed = [r, g, b].map((channel) => Math.round(channel * (1 - mix) + gray * mix));
  return `rgb(${mixed[0]},${mixed[1]},${mixed[2]})`;
}

function mixHex(hex: string, target: string, amount: number) {
  const sourceRgb = hexToRgb(hex);
  const targetRgb = hexToRgb(target);
  return rgbToHex(
    sourceRgb.r + (targetRgb.r - sourceRgb.r) * amount,
    sourceRgb.g + (targetRgb.g - sourceRgb.g) * amount,
    sourceRgb.b + (targetRgb.b - sourceRgb.b) * amount,
  );
}

function shadeBiomeColor(hex: string, shadeIndex: number) {
  const variants = [
    { target: "#000000", amount: 0.18 },
    { target: "#1d4ed8", amount: 0.34 },
    { target: "#ffffff", amount: 0.42 },
    { target: "#1d4ed8", amount: 0.28 },
    { target: "#f97316", amount: 0.3 },
    { target: "#7c3aed", amount: 0.3 },
  ];
  const variant = variants[Math.abs(shadeIndex) % variants.length] ?? variants[0];
  return mixHex(hex, variant.target, variant.amount);
}

const FALLBACK_MONSTER_COLORS = ["#a855f7", "#38bdf8", "#f97316", "#22c55e", "#f43f5e"];

const TERRAIN_TYPE_TO_AREA: Record<TerrainType, string> = {
  grass: "Grass",
  sand: "Sand",
  volcano: "Volcano",
  swamp: "Swamp",
  rock: "Rock",
  snow: "Snow",
  ground: "Ground",
};

const AREA_TO_TERRAIN_TYPE = Object.fromEntries(
  Object.entries(TERRAIN_TYPE_TO_AREA).map(([terrain, area]) => [area.toLowerCase(), terrain]),
) as Record<string, TerrainType>;

function getNativeIndex(index: number, cellCount: number, nativeCount: number) {
  return Math.min(nativeCount - 1, Math.floor((index * nativeCount) / cellCount));
}

function areaKey(spawn: MonsterSpawn) {
  return `${spawn.area.trim().toLowerCase()}|${spawn.level}`;
}

function getEntryTerrain(entry: WeeklyMonsterEntry) {
  const spawn = entry.spawns.find((candidate) => candidate.area && candidate.area.toLowerCase() !== "dispatch");
  return spawn ? AREA_TO_TERRAIN_TYPE[spawn.area.trim().toLowerCase()] : undefined;
}

function getWeeklyMonsterStyles(entries: WeeklyMonsterEntry[]) {
  const biomeCounts = new Map<TerrainType, number>();
  return new Map(entries.map((entry, index) => {
    const terrain = getEntryTerrain(entry);
    if (!terrain) {
      return [entry.name, {
        color: FALLBACK_MONSTER_COLORS[index % FALLBACK_MONSTER_COLORS.length],
        patternIndex: index,
      }];
    }
    const shadeIndex = biomeCounts.get(terrain) ?? 0;
    biomeCounts.set(terrain, shadeIndex + 1);
    return [entry.name, {
      color: shadeBiomeColor(TERRAIN_COLORS[terrain], shadeIndex),
      patternIndex: shadeIndex,
    }];
  }));
}

function drawMonsterTilePattern(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  cellSize: number,
  style: WeeklyMonsterStyle,
) {
  const pattern = style.patternIndex % 6;
  if (pattern === 0 || cellSize < 2) return;
  const size = Math.ceil(cellSize);
  const stroke = Math.max(1, Math.floor(cellSize / 5));
  ctx.save();
  ctx.strokeStyle = getPatternOverlayColor(style.color, 0.52);
  ctx.fillStyle = getPatternOverlayColor(style.color, 0.5);
  ctx.lineWidth = stroke;
  ctx.globalAlpha = 1;

  if (pattern === 1) {
    ctx.beginPath();
    ctx.moveTo(px, py + size);
    ctx.lineTo(px + size, py);
    ctx.stroke();
  } else if (pattern === 2) {
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + size, py + size);
    ctx.stroke();
  } else if (pattern === 3) {
    ctx.fillRect(px, py + Math.floor(size / 2), size, stroke);
  } else if (pattern === 4) {
    ctx.fillRect(px + Math.floor(size / 2), py, stroke, size);
  } else {
    const dotSize = Math.max(1, Math.floor(cellSize / 2));
    ctx.fillRect(px + Math.floor((size - dotSize) / 2), py + Math.floor((size - dotSize) / 2), dotSize, dotSize);
  }
  ctx.restore();
}

function getSelectorPatternBackground(style: WeeklyMonsterStyle) {
  const overlay = getPatternOverlayColor(style.color, 0.34);
  const pattern = style.patternIndex % 6;
  if (pattern === 1) return `repeating-linear-gradient(135deg, transparent 0 6px, ${overlay} 6px 9px)`;
  if (pattern === 2) return `repeating-linear-gradient(45deg, transparent 0 6px, ${overlay} 6px 9px)`;
  if (pattern === 3) return `repeating-linear-gradient(0deg, transparent 0 7px, ${overlay} 7px 10px)`;
  if (pattern === 4) return `repeating-linear-gradient(90deg, transparent 0 7px, ${overlay} 7px 10px)`;
  if (pattern === 5) return `radial-gradient(circle at center, ${overlay} 0 3px, transparent 3px)`;
  return undefined;
}

function WeeklySpawnMiniMap({
  entries,
  disabledMonsters,
  coveredAreaKeys,
  onToggleMonster,
  onToggleArea,
}: {
  entries: WeeklyMonsterEntry[];
  disabledMonsters: string[];
  coveredAreaKeys: string[];
  onToggleMonster: (monsterName: string) => void;
  onToggleArea: (spawn: MonsterSpawn) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState<{ spawn: MonsterSpawn; monsters: string[] } | null>(null);

  const disabledSet = useMemo(() => new Set(disabledMonsters), [disabledMonsters]);
  const coveredSet = useMemo(() => new Set(coveredAreaKeys), [coveredAreaKeys]);
  const monsterStyles = useMemo(() => getWeeklyMonsterStyles(entries), [entries]);
  const spawnMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const entry of entries) {
      for (const spawn of entry.spawns) {
        const key = areaKey(spawn);
        map.set(key, [...(map.get(key) ?? []), entry.name]);
      }
    }
    return map;
  }, [entries]);

  const getSpawnAtPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const rows = FULL_TERRAIN_MAP.length;
    const cols = FULL_TERRAIN_MAP[0]?.length ?? 0;
    const cellSize = Math.max(1, Math.min(rect.width / cols, rect.height / rows));
    const mapWidth = cellSize * cols;
    const mapHeight = cellSize * rows;
    const offsetX = (rect.width - mapWidth) / 2;
    const offsetY = (rect.height - mapHeight) / 2;
    const localX = clientX - rect.left - offsetX;
    const localY = clientY - rect.top - offsetY;
    if (localX < 0 || localY < 0 || localX > mapWidth || localY > mapHeight) return null;
    const x = Math.max(0, Math.min(cols - 1, Math.floor(localX / cellSize)));
    const y = Math.max(0, Math.min(rows - 1, Math.floor(localY / cellSize)));
    const terrain = mapTerrainCodeToType(FULL_TERRAIN_MAP[y]?.[x]);
    if (!terrain) return null;
    const nativeY = getNativeIndex(y, rows, NATIVE_MAP.length);
    const nativeX = getNativeIndex(x, cols, NATIVE_MAP[0]?.length ?? 0);
    const level = NATIVE_MAP[nativeY]?.[nativeX]?.level;
    if (!Number.isFinite(level)) return null;
    const spawn = { area: TERRAIN_TYPE_TO_AREA[terrain], level };
    const monsters = spawnMap.get(areaKey(spawn)) ?? [];
    return monsters.length ? { spawn, monsters } : null;
  }, [spawnMap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const rows = FULL_TERRAIN_MAP.length;
      const cols = FULL_TERRAIN_MAP[0]?.length ?? 0;
      const rect = wrap.getBoundingClientRect();
      const size = Math.max(320, Math.min(760, Math.floor(rect.width)));
      const width = size;
      const height = size;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const drawWidth = canvas.width;
      const drawHeight = canvas.height;
      ctx.clearRect(0, 0, drawWidth, drawHeight);
      const cellSize = Math.max(1, Math.min(drawWidth / cols, drawHeight / rows));
      const mapWidth = cellSize * cols;
      const mapHeight = cellSize * rows;
      const offsetX = (drawWidth - mapWidth) / 2;
      const offsetY = (drawHeight - mapHeight) / 2;

      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const terrain = mapTerrainCodeToType(FULL_TERRAIN_MAP[y]?.[x]);
          const nativeY = getNativeIndex(y, rows, NATIVE_MAP.length);
          const nativeX = getNativeIndex(x, cols, NATIVE_MAP[0]?.length ?? 0);
          const level = NATIVE_MAP[nativeY]?.[nativeX]?.level;
          const spawn = terrain && Number.isFinite(level) ? { area: TERRAIN_TYPE_TO_AREA[terrain], level } : null;
          const monstersHere = spawn ? (spawnMap.get(areaKey(spawn)) ?? []) : [];
          const activeMonsters = monstersHere.filter((name) => !disabledSet.has(name));
          const hasWeeklySpawn = monstersHere.length > 0;
          const hasActiveSpawn = activeMonsters.length > 0;
          const isCovered = spawn ? coveredSet.has(areaKey(spawn)) : false;
          const terrainColor = terrain ? TERRAIN_COLORS[terrain] : "#172033";
          ctx.fillStyle = hasActiveSpawn ? terrainColor : desaturateHex(terrainColor);
          ctx.globalAlpha = hasActiveSpawn ? 0.95 : hasWeeklySpawn ? 0.62 : 0.42;
          const px = Math.round(offsetX + x * cellSize);
          const py = Math.round(offsetY + y * cellSize);
          const tileWidth = Math.max(1, Math.round(offsetX + (x + 1) * cellSize) - px);
          const tileHeight = Math.max(1, Math.round(offsetY + (y + 1) * cellSize) - py);
          const patternSize = Math.max(tileWidth, tileHeight);
          ctx.fillRect(px, py, tileWidth, tileHeight);
          ctx.globalAlpha = 1;
          if (hasActiveSpawn) {
            const activeStyles = activeMonsters
              .map((name, index) => monsterStyles.get(name) ?? { color: FALLBACK_MONSTER_COLORS[index % FALLBACK_MONSTER_COLORS.length], patternIndex: index });
            if (activeStyles.length === 1) {
              const style = activeStyles[0];
              ctx.fillStyle = style.color;
              ctx.globalAlpha = 0.68;
              ctx.fillRect(px, py, tileWidth, tileHeight);
              ctx.globalAlpha = 1;
              drawMonsterTilePattern(ctx, px, py, patternSize, style);
            } else {
              const checkerIndex = (x + y) % activeStyles.length;
              const style = activeStyles[checkerIndex] ?? activeStyles[0];
              ctx.fillStyle = style.color;
              ctx.globalAlpha = 0.72;
              ctx.fillRect(px, py, tileWidth, tileHeight);
              ctx.globalAlpha = 1;
              drawMonsterTilePattern(ctx, px, py, patternSize, style);
            }
          }
          if (isCovered && hasWeeklySpawn) {
            ctx.fillStyle = "rgba(16,185,129,0.72)";
            ctx.fillRect(px, py, Math.max(1, tileWidth * 0.45), Math.max(1, tileHeight * 0.45));
          }
        }
      }
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [coveredSet, disabledSet, entries, monsterStyles, spawnMap]);

  return (
    <div className="mx-auto w-full max-w-[800px] rounded-lg border border-border bg-muted/10 p-2">
      <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">Weekly Spawn Map</p>
      <div className="mb-2 flex flex-wrap items-start gap-2">
        {entries.map((entry, index) => {
          const disabled = disabledSet.has(entry.name);
          const monsterStyle = monsterStyles.get(entry.name) ?? { color: FALLBACK_MONSTER_COLORS[index % FALLBACK_MONSTER_COLORS.length], patternIndex: index };
          const textColor = getReadableTextColor(monsterStyle.color);
          return (
            <button
              key={entry.name}
              type="button"
              onClick={() => onToggleMonster(entry.name)}
              className={cn(
                "flex w-[86px] flex-col items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-semibold leading-tight transition-colors",
                disabled ? "border-border bg-muted/30 text-muted-foreground/50" : "border-transparent",
              )}
              style={disabled ? undefined : { backgroundColor: monsterStyle.color, backgroundImage: getSelectorPatternBackground(monsterStyle), color: textColor }}
            >
              <span className="flex h-11 w-11 items-center justify-center">
                {entry.monster?.icon ? (
                  <img src={entry.monster.icon} alt="" className="h-full w-full object-contain" loading="lazy" style={{ imageRendering: "pixelated" }} />
                ) : (
                  <span className="flex h-full w-full items-center justify-center">
                    <Trophy className="w-3.5 h-3.5 opacity-50" />
                  </span>
                )}
              </span>
              <span className="line-clamp-2 min-h-[1.5rem] break-words">{entry.name}</span>
            </button>
          );
        })}
      </div>
      <div ref={wrapRef} className="relative aspect-square w-full overflow-hidden rounded-md border border-border/60 bg-background/70">
        <canvas
          ref={canvasRef}
          className="mx-auto block aspect-square w-full cursor-pointer"
          onMouseMove={(event) => setHovered(getSpawnAtPoint(event.clientX, event.clientY))}
          onMouseLeave={() => setHovered(null)}
          onClick={(event) => {
            const hit = getSpawnAtPoint(event.clientX, event.clientY);
            if (hit) onToggleArea(hit.spawn);
          }}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <div className="flex flex-wrap gap-2">
          <span>Bright: selected monster spawns</span>
          <span>Dim: inactive or hidden</span>
          <span>Green: covered</span>
        </div>
        <div className="min-h-4 text-right">
          {hovered ? (
            <span>
              {hovered.spawn.area} Lv{hovered.spawn.level}: {hovered.monsters.join(", ")}
            </span>
          ) : (
            <span>Hover or tap a bright area</span>
          )}
        </div>
      </div>
    </div>
  );
}

function useSharedData() {
  return useQuery({
    queryKey: ["ka-reference"],
    queryFn: () => loadSharedReferenceData<WeeklySharedData>(),
    initialData: () => localSharedData as WeeklySharedData,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

function recordedConquestSpawns(name: string, sightings: Record<string, CommunitySighting[]>) {
  return mergeUniqueSpawns(MINED_MONSTER_SUMMARY_MAP[name]?.nativeMapSpawns, sightings[name] ?? []);
}

const MAX_WORLD_AREA_LEVEL = Math.max(...NATIVE_MAP.flat().map(({ level }) => level));

function waterSpawnLabel(name: string) {
  const monster = MINED_MONSTER_SUMMARY_MAP[name];
  if (monster?.terrainCode !== 0) return null;
  const min = monster.areaLevelMin.toLocaleString();
  // Use “+” only if there are no higher map levels beyond the native upper bound.
  const end = monster.areaLevelMax >= MAX_WORLD_AREA_LEVEL ? "+" : `–${monster.areaLevelMax.toLocaleString()}`;
  return `Water Lv${min}${end}`;
}

function groupConquestSpawns(spawns: MonsterSpawn[]) {
  const groups = new Map<string, { area: string; minLevel: number; spawns: MonsterSpawn[] }>();
  for (const spawn of spawns) {
    const area = spawn.area.trim();
    const key = area.toLowerCase();
    if (!key) continue;
    const group = groups.get(key) ?? { area, minLevel: spawn.level, spawns: [] };
    // Use actual recorded levels, not the potentially in-between CSV threshold.
    group.minLevel = Math.min(group.minLevel, spawn.level);
    group.spawns.push(spawn);
    groups.set(key, group);
  }
  return Array.from(groups.entries());
}

function ConquestCalendarCard({
  entry, isCurrent, shown, equipIcons, diamondsIcon, communitySightings, onOpen,
}: {
  entry: AutomaticWeeklyConquest;
  isCurrent: boolean;
  shown: CalendarContent;
  equipIcons: Record<string, string>;
  diamondsIcon?: string;
  communitySightings: Record<string, CommunitySighting[]>;
  onOpen: () => void;
}) {
  const reward = entry.reward;
  const showRewards = shown.equipment || shown.jobs || shown.diamonds;
  const equipment = shown.equipment && reward.equipment;
  const equipmentIcon = equipment ? getEquipmentIcon(equipIcons, equipment) : undefined;
  const showJob = shown.jobs && reward.jobName && reward.jobRank;
  const showDiamonds = shown.diamonds && reward.diamonds > 0;
  return (
    <article className={cn("relative flex h-full min-w-0 flex-col rounded-xl border px-3 py-2 transition-colors hover:border-primary hover:bg-primary/10",
      isCurrent ? "border-primary/70 bg-primary/5" : "border-border bg-muted/25")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pr-16">
        <h3 className="text-sm font-semibold leading-5 text-foreground">{entry.name}</h3>
        {isCurrent && <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">This week</span>}
      </div>
      <div className="text-xs leading-4 text-muted-foreground">{formatCalendarRange(entry.startedAt, entry.endsAt)}</div>
      {(showRewards || shown.spawns) && (
        <div className={cn("mt-1.5 grid items-start gap-2", showRewards && shown.spawns && "grid-cols-[minmax(0,2fr)_minmax(0,3fr)]")}>
          {showRewards && (
            <section aria-label="Rewards" className="min-w-0">
              <h4 className="sr-only">Rewards</h4>
              <ul className={cn("flex gap-x-3 gap-y-0.5 text-sm font-medium leading-4 text-foreground", shown.spawns ? "flex-col" : "flex-wrap")}>
                {equipment && <li className="flex min-h-9 items-center gap-1.5">
                  {equipmentIcon ? <img src={equipmentIcon} alt="" loading="lazy" className="size-9 shrink-0 object-contain [image-rendering:pixelated]" />
                    : <Trophy aria-hidden="true" className="size-7 shrink-0 text-muted-foreground" />}
                  <span>{equipment}</span>
                </li>}
                {showJob && <li className="flex min-h-9 items-center gap-1.5">
                  <CharacterPreviewCanvas jobName={reward.jobName} rank={reward.jobRank} variant={1} equipState="right" scale={2} poseFrame={0} label="" className="size-9 shrink-0 object-contain [image-rendering:pixelated]" />
                  <span>{reward.jobRank} · {reward.jobName}</span>
                </li>}
                {showDiamonds && <li className="flex min-h-9 items-center gap-1.5">
                  {diamondsIcon ? <img src={diamondsIcon} alt="" loading="lazy" className="size-9 shrink-0 object-contain [image-rendering:pixelated]" />
                    : <Diamond aria-hidden="true" className="size-7 shrink-0 text-muted-foreground" />}
                  <span>{reward.diamonds.toLocaleString()} diamonds</span>
                </li>}
                {!equipment && !showJob && !showDiamonds && <li className="text-muted-foreground">No rewards recorded for these filters.</li>}
              </ul>
            </section>
          )}
          {shown.spawns && (
            <section aria-label="Spawns and kill counts" className={cn("min-w-0", showRewards && "border-l border-border/70 pl-2")}>
              <h4 className="sr-only">Spawns &amp; kills</h4>
              {entry.monsters.length ? (
                <ul className={cn("divide-y divide-border/60", !showRewards && "grid grid-cols-2 gap-x-3 divide-y-0")}>
                  {entry.monsters.map((name) => {
                    const icon = getMonsterSprite(name)?.src;
                    const count = entry.monsterCounts?.[name];
                    const spawns = groupConquestSpawns(recordedConquestSpawns(name, communitySightings));
                    const waterSpawn = waterSpawnLabel(name);
                    return (
                      <li key={name} className="flex min-h-8 items-center gap-1.5">
                        <span className="flex size-8 shrink-0 items-center justify-center">
                          {icon ? <img src={icon} alt="" loading="lazy" className="size-8 object-contain [image-rendering:pixelated]" />
                            : <Trophy aria-hidden="true" className="size-5 text-muted-foreground" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium leading-4">{name}</div>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-1 text-xs leading-4">
                            <span className="text-muted-foreground">
                              {waterSpawn ?? (spawns.length ? spawns.map(([, group]) => `${group.area} Lv${group.minLevel}+`).join(" · ") : "No recorded spawn levels")}
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums text-foreground">{count != null && count > 0 ? `${count.toLocaleString()} kills` : "Kills not recorded"}</span>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="text-sm text-muted-foreground">No monsters recorded.</p>}
            </section>
          )}
        </div>
      )}
      <button type="button" aria-label={`View ${entry.name}`} onClick={onOpen}
        className="absolute inset-0 w-full rounded-xl text-xs font-semibold leading-5 text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="absolute right-2 top-2 inline-flex items-center gap-0.5">View <ChevronRight aria-hidden="true" className="size-4" /></span>
      </button>
    </article>
  );
}

export default function WeeklyConquestPage() {
  const { data, isLoading } = useSharedData();
  const monsters = data?.monsters ?? {};
  const equipIcons = data?.equipIcons ?? {};
  const diamondsIcon = getItemIcon("Diamonds");
  const fallbackWeeklyConquest: WeeklyConquest = data?.weeklyConquest ?? null;
  const [, navigate] = useLocation();
  const search = useSearch();
  const showConquestCalendar = new URLSearchParams(search).get("view") === "calendar";
  const [calendarRange, setCalendarRange] = useState<CalendarRange>("upcoming");
  const [calendarLimit, setCalendarLimit] = useState(CALENDAR_PAGE_SIZE);
  const [calendarContent, setCalendarContent] = useState<CalendarContent>({
    equipment: true, jobs: true, diamonds: true, spawns: true,
  });
  const eventTitleRef = useRef<HTMLHeadingElement>(null);
  const changeView = (calendar: boolean) => navigate(calendar ? "/weekly-conquest?view=calendar" : "/weekly-conquest");
  const openEventDetails = () => {
    if (!showConquestCalendar) return;
    changeView(false);
    requestAnimationFrame(() => eventTitleRef.current?.focus());
  };
  const [timeNow, setTimeNow] = useState(() => Date.now());
  const [conquestOffset, setConquestOffset] = useState(0);
  const [manualConquestId, setManualConquestId] = useState<string>("0");
  const [manualConquestError, setManualConquestError] = useState<string | null>(null);
  const [deploymentQuery, setDeploymentQuery] = useState("");
  const [deploymentOpen, setDeploymentOpen] = useState(false);
  const [disabledMapMonsters, setDisabledMapMonsters] = useState<string[]>([]);
  const [expandedSpawnGroups, setExpandedSpawnGroups] = useState<string[]>([]);
  const [showLevelsOverlay, setShowLevelsOverlay] = useState(false);
  const [mapTerrainMode, setMapTerrainMode] = useState<"restored" | "wasteland">("restored");
  const [communitySightings] = useState<Record<string, CommunitySighting[]>>(() => readCommunitySightings());
  const [coveredConquestAreas, setCoveredConquestAreas] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("ka_conquest_covered_areas");
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const deploymentBoxRef = useRef<HTMLDivElement | null>(null);

  const { data: conquestTimeline } = useQuery({
    queryKey: ["weekly-conquest-automatic"],
    queryFn: () => buildLocalAutomaticWeeklyConquestTimeline(new Date(), "all"),
    initialData: () => buildLocalAutomaticWeeklyConquestTimeline(undefined, "all"),
    initialDataUpdatedAt: Date.now(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const currentTimeline = useMemo(
    () => resolveAutomaticWeeklyConquestTimelineForNow(conquestTimeline, new Date(timeNow), "all"),
    [conquestTimeline, timeNow],
  );

  const browsedConquest = currentTimeline.entries.find(
    (entry) => entry.id === (currentTimeline.currentId + conquestOffset),
  ) ?? null;

  const weeklyConquest: WeeklyConquest = browsedConquest
    ? { monsters: browsedConquest.monsters, reward: browsedConquest.reward, monsterCounts: browsedConquest.monsterCounts }
    : fallbackWeeklyConquest;
  const hasJobReward = Boolean(weeklyConquest?.reward?.jobName && weeklyConquest?.reward?.jobRank);
  const equipmentRewardIcon = weeklyConquest?.reward?.equipment
    ? getEquipmentIcon(equipIcons, weeklyConquest.reward.equipment)
    : undefined;

  const conquestMeta = browsedConquest
    ? {
        title: browsedConquest.name,
        subtitle: "",
        range: `${new Date(browsedConquest.startedAt).toLocaleString()} - ${new Date(browsedConquest.endsAt).toLocaleString()}`,
        isCurrent: conquestOffset === 0,
      }
    : fallbackWeeklyConquest?.updatedBy
      ? {
          title: "Manual fallback",
          subtitle: `Last updated by ${fallbackWeeklyConquest.updatedBy}`,
          range: fallbackWeeklyConquest.updatedAt ? new Date(fallbackWeeklyConquest.updatedAt).toLocaleString() : "",
          isCurrent: true,
        }
      : null;

  const canGoPrevious = Boolean(currentTimeline.entries.find((entry) => entry.id === currentTimeline.currentId + conquestOffset - 1));
  const canGoNext = Boolean(currentTimeline.entries.find((entry) => entry.id === currentTimeline.currentId + conquestOffset + 1));
  const currentTimelineId = currentTimeline.currentId;
  const calendarEntries = useMemo(() => {
    const entries = currentTimeline.entries;
    if (calendarRange === "all") return entries;
    if (calendarRange === "past") return entries.filter((entry) => entry.id < currentTimelineId).reverse();
    return entries.filter((entry) => entry.id >= currentTimelineId).slice(0, CONQUEST_CALENDAR_FUTURE_WEEKS + 1);
  }, [calendarRange, currentTimeline.entries, currentTimelineId]);
  const visibleCalendarEntries = calendarEntries.slice(0, calendarLimit);
  const firstEventNumber = (currentTimeline.entries[0]?.id ?? 0) + 1;
  const lastEventNumber = (currentTimeline.entries.at(-1)?.id ?? 0) + 1;
  const selectedConquestId = currentTimelineId + conquestOffset;
  const isOngoingEvent = browsedConquest ? timeNow >= browsedConquest.startedAt && timeNow < browsedConquest.endsAt : false;

  useEffect(() => {
    setManualConquestId(String(selectedConquestId + 1));
  }, [selectedConquestId]);

  const selectConquestById = useCallback((value: number) => {
    if (!currentTimeline.entries.length) return;
    const targetId = value - 1;
    const entry = currentTimeline.entries.find((entryItem) => entryItem.id === targetId);
    if (!entry) {
      setManualConquestError("This event is not in the recorded schedule.");
      return;
    }
    setManualConquestError(null);
    setConquestOffset(entry.id - currentTimelineId);
    return true;
  }, [currentTimeline.entries, currentTimelineId]);
  const weeklyMonsterEntries = useMemo<WeeklyMonsterEntry[]>(() => {
    return (weeklyConquest?.monsters ?? []).map((monsterName) => {
      const monster = monsters[monsterName];
      const sprite = getMonsterSprite(monsterName);
      const count = weeklyConquest?.monsterCounts?.[monsterName];
      return {
        name: monsterName,
        count,
        monster: {
          ...(monster ?? { spawns: [] }),
          icon: sprite?.src,
        },
        sprite,
        // Canonical spawn source: mined native map + optional community sightings.
        // Ignore legacy shared monster.spawns to prevent stale/incorrect conquest levels.
        spawns: recordedConquestSpawns(monsterName, communitySightings),
      };
    });
  }, [communitySightings, monsters, weeklyConquest]);

  const toggleMapMonster = useCallback((monsterName: string) => {
    setDisabledMapMonsters((current) => (
      current.includes(monsterName)
        ? current.filter((name) => name !== monsterName)
        : [...current, monsterName]
    ));
  }, []);

  const weeklyMonsterStyles = useMemo(() => getWeeklyMonsterStyles(weeklyMonsterEntries), [weeklyMonsterEntries]);

  const weeklyCoverageAreas = useMemo(() => {
    const coverage: Array<{ area: string; level: number }> = [];
    for (const entry of weeklyMonsterEntries) {
      if (disabledMapMonsters.includes(entry.name)) {
        continue;
      }
      // Wasteland uses the region's native terrain and level rather than the tile's original terrain.
      const mined = MINED_MONSTER_SUMMARY_MAP[entry.name];
      const spawns = mapTerrainMode === "wasteland"
        ? (mined ? NATIVE_MAP.flat().filter(region =>
          region.terrain === mined.terrainName.toLowerCase() &&
          region.level >= mined.areaLevelMin && region.level <= mined.areaLevelMax
        ).map(region => ({ area: mined.terrainName, level: region.level })) : [])
        : entry.spawns;
      for (const spawn of spawns) {
        if (!spawn.area || spawn.area.toLowerCase() === "dispatch") {
          continue;
        }
        coverage.push({
          area: spawn.area,
          level: spawn.level,
        });
      }
    }
    return coverage;
  }, [disabledMapMonsters, weeklyMonsterEntries, mapTerrainMode]);

  const conquestCountdown = useMemo(() => {
    if (!browsedConquest || !isOngoingEvent) return "";
    const diff = browsedConquest.endsAt - timeNow;
    if (diff <= 0) return "Event ending soon";
    const totalSeconds = Math.floor(diff / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s remaining`;
  }, [browsedConquest, isOngoingEvent, timeNow]);

  useEffect(() => {
    const interval = window.setInterval(() => setTimeNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    setConquestOffset(0);
  }, [currentTimeline.currentId]);

  useEffect(() => {
    localStorage.setItem("ka_conquest_covered_areas", JSON.stringify(coveredConquestAreas));
  }, [coveredConquestAreas]);

  const conquestAreaKey = useCallback((spawn: MonsterSpawn) => `${spawn.area.trim().toLowerCase()}|${spawn.level}`, []);
  const toggleConquestArea = useCallback((spawn: MonsterSpawn) => {
    const key = conquestAreaKey(spawn);
    setCoveredConquestAreas((current) => current.includes(key) ? current.filter((value) => value !== key) : [...current, key]);
  }, [conquestAreaKey]);
  const isConquestAreaCovered = useCallback((spawn: MonsterSpawn) => coveredConquestAreas.includes(conquestAreaKey(spawn)), [coveredConquestAreas, conquestAreaKey]);

  const availableConquestDeployments = useMemo(() => {
    const seen = new Set<string>();
    const results: Array<{ label: string; spawn: MonsterSpawn }> = [];
    for (const entry of weeklyMonsterEntries) {
      for (const spawn of entry.spawns) {
        if (!spawn.area || spawn.area === "Dispatch") continue;
        const key = `${spawn.area.trim().toLowerCase()}|${spawn.level}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({ label: `${spawn.area} Lv${spawn.level}`, spawn });
      }
    }
    return results.sort((a, b) => {
      const areaCmp = a.spawn.area.localeCompare(b.spawn.area);
      if (areaCmp !== 0) return areaCmp;
      return a.spawn.level - b.spawn.level;
    });
  }, [weeklyMonsterEntries]);

  const filteredConquestDeployments = useMemo(() => {
    const q = deploymentQuery.trim().toLowerCase();
    if (!q) return availableConquestDeployments;
    return availableConquestDeployments.filter(({ label, spawn }) => {
      const normalizedLabel = label.toLowerCase();
      const area = spawn.area.toLowerCase();
      const level = String(spawn.level);
      const compact = `${area} lv${level}`;
      return normalizedLabel.includes(q) || area.includes(q) || level.includes(q) || compact.includes(q.replace(/\s+/g, " ").trim());
    });
  }, [deploymentQuery, availableConquestDeployments]);

  const addDeploymentFromSearch = useCallback((spawn: MonsterSpawn) => {
    if (!isConquestAreaCovered(spawn)) toggleConquestArea(spawn);
    setDeploymentQuery("");
    setDeploymentOpen(false);
  }, [isConquestAreaCovered, toggleConquestArea]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (!deploymentBoxRef.current) return;
      if (!deploymentBoxRef.current.contains(event.target as Node)) setDeploymentOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  return (
    <div className="min-h-screen bg-background transition-colors">
      <div className={cn("mx-auto px-3 sm:px-6", showConquestCalendar ? "max-w-[2000px] py-3" : "max-w-7xl py-5 sm:py-7")}>
        <header className={cn("flex flex-wrap items-end gap-x-8 gap-y-2", showConquestCalendar ? "mb-2" : "mb-4")}>
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              <Trophy aria-hidden="true" className="size-6 shrink-0 text-amber-500" />Weekly Conquest
            </h1>
            {!showConquestCalendar && <p className="mt-1 text-sm text-muted-foreground">Browse weekly rewards or plan where to deploy.</p>}
          </div>
          <nav aria-label="Weekly Conquest views" className="flex flex-wrap gap-2">
            <Button asChild size="default" variant={showConquestCalendar ? "outline" : "default"} className="min-h-11">
              <Link href="/weekly-conquest" aria-current={!showConquestCalendar ? "page" : undefined}>Event details</Link>
            </Button>
            <Button asChild size="default" variant={showConquestCalendar ? "default" : "outline"} className={cn("min-h-11 gap-2", !showConquestCalendar && "border-primary/50 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary")}>
              <Link href="/weekly-conquest?view=calendar" aria-current={showConquestCalendar ? "page" : undefined}>
                <CalendarDays aria-hidden="true" className="size-5" /> Event calendar
              </Link>
            </Button>
          </nav>
        </header>

        {isLoading ? (
          <div className="flex items-center justify-center py-16"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-4">
            <section aria-label={showConquestCalendar ? "Event calendar" : "Selected conquest event"} className="rounded-xl border border-border bg-card p-3 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  {!showConquestCalendar && <p className="text-sm font-semibold text-primary">
                    {conquestMeta?.isCurrent ? "This week" : conquestOffset < 0 ? "Past event" : "Upcoming event"}
                  </p>}
                  <h2 ref={eventTitleRef} tabIndex={-1} className="mt-0.5 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                    {showConquestCalendar ? "Event calendar" : conquestMeta?.title ?? "Weekly event"}
                  </h2>
                  {!showConquestCalendar && <p className="mt-1 text-sm leading-5 text-muted-foreground">{conquestMeta?.range}</p>}
                  {!showConquestCalendar && conquestMeta?.subtitle && <p className="mt-1 text-sm text-muted-foreground">{conquestMeta.subtitle}</p>}
                  {!showConquestCalendar && conquestCountdown && (
                    <p className="mt-2 text-sm font-medium tabular-nums text-amber-700 dark:text-amber-300">{conquestCountdown}</p>
                  )}
                </div>
                <form className={cn("text-sm", showConquestCalendar && "flex flex-wrap items-center gap-x-2")} onSubmit={(event) => {
                  event.preventDefault();
                  const id = Number(manualConquestId);
                  if (!Number.isInteger(id) || id < firstEventNumber || id > lastEventNumber) {
                    setManualConquestError(`Enter a number between ${firstEventNumber} and ${lastEventNumber}.`);
                    return;
                  }
                  if (selectConquestById(id)) openEventDetails();
                }}>
                  <label htmlFor="conquest-event-number" className="font-medium">Find an event by number</label>
                  <div className={cn("flex items-center gap-2", !showConquestCalendar && "mt-1.5")}>
                    <Input id="conquest-event-number" type="number" min={firstEventNumber} max={lastEventNumber} inputMode="numeric"
                      value={manualConquestId}
                      onChange={(event) => {
                        setManualConquestError(null);
                        setManualConquestId(event.target.value.replace(/[^0-9]/g, ""));
                      }}
                      className="h-11 w-24 text-base" aria-describedby={manualConquestError ? "conquest-number-error" : undefined} />
                    <Button type="submit" variant="outline" className="h-11">Go</Button>
                  </div>
                  {manualConquestError && <p id="conquest-number-error" role="status" className="mt-2 text-sm text-destructive">{manualConquestError}</p>}
                </form>
              </div>

              {showConquestCalendar ? (
                <>
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div aria-label="Weeks to show" role="group" className="flex flex-wrap gap-1.5">
                      {CALENDAR_RANGES.map(([range, label]) => (
                        <Button key={range} type="button" className="min-h-10 px-2.5 sm:min-h-9"
                          variant={calendarRange === range ? "secondary" : "outline"}
                          aria-pressed={calendarRange === range}
                          onClick={() => { setCalendarRange(range); setCalendarLimit(CALENDAR_PAGE_SIZE); }}>
                          {label}
                        </Button>
                      ))}
                    </div>
                    <div role="group" aria-label="Show on event cards" className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-0.5 text-sm font-medium text-muted-foreground">Show:</span>
                      {CALENDAR_CONTENT.map(([key, label]) => (
                        <Button key={key} type="button" aria-pressed={calendarContent[key]}
                          variant="outline" className={cn("min-h-10 gap-1 px-2.5 sm:min-h-9", calendarContent[key] && "border-primary/50 bg-primary/10 text-foreground")}
                          onClick={() => setCalendarContent((current) => ({ ...current, [key]: !current[key] }))}>
                          <span className={cn("flex size-4 items-center justify-center rounded border", calendarContent[key] ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/60")}>
                            {calendarContent[key] && <Check aria-hidden="true" className="size-3" />}
                          </span>
                          {label}
                        </Button>
                      ))}
                    </div>
                    {!!visibleCalendarEntries.length && (
                      <p role="status" className="sr-only lg:not-sr-only lg:ml-auto lg:text-sm lg:text-muted-foreground">
                        {visibleCalendarEntries.length === calendarEntries.length
                          ? `${calendarEntries.length} events`
                          : `Showing ${visibleCalendarEntries.length} of ${calendarEntries.length} events`}
                      </p>
                    )}
                  </div>
                  {visibleCalendarEntries.length ? (
                    <>
                      <ul className="mt-2 grid gap-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {visibleCalendarEntries.map((entry) => (
                          <li key={entry.id} className="min-w-0">
                            <ConquestCalendarCard entry={entry} isCurrent={entry.id === currentTimelineId}
                              shown={calendarContent} equipIcons={equipIcons} diamondsIcon={diamondsIcon} communitySightings={communitySightings}
                              onOpen={() => { if (selectConquestById(entry.id + 1)) openEventDetails(); }} />
                          </li>
                        ))}
                      </ul>
                      {visibleCalendarEntries.length < calendarEntries.length && (
                        <ProgressiveListMore visibleCount={calendarLimit} totalCount={calendarEntries.length} variant="outline" className="mt-4 min-h-11"
                          onMore={() => setCalendarLimit((limit) => limit + CALENDAR_PAGE_SIZE)}>Show more events</ProgressiveListMore>
                      )}
                    </>
                  ) : <p className="mt-4 text-sm text-muted-foreground">No events recorded for this range.</p>}
                </>
              ) : (
                <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Browse event weeks">
                  <Button type="button" variant="outline" className="min-h-11 gap-1.5" disabled={!canGoPrevious}
                    onClick={() => setConquestOffset((value) => value - 1)}><ChevronLeft aria-hidden="true" className="size-4" /> Previous week</Button>
                  {conquestOffset !== 0 && <Button type="button" variant="secondary" className="min-h-11" onClick={() => setConquestOffset(0)}>Back to this week</Button>}
                  <Button type="button" variant="outline" className="min-h-11 gap-1.5" disabled={!canGoNext}
                    onClick={() => setConquestOffset((value) => value + 1)}>Next week <ChevronRight aria-hidden="true" className="size-4" /></Button>
                </div>
              )}
            </section>

            {!showConquestCalendar && <div className="space-y-4">
                <section aria-label="Event rewards" className="rounded-xl border border-border bg-card p-3 sm:p-5">
                  <h3 className="text-lg font-semibold">Event rewards</h3>
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                    <div className="rounded-md border border-border/60 bg-background/45 flex items-center gap-3 px-3 py-2.5">
                      <p className="text-base font-semibold text-foreground">{weeklyConquest?.reward?.equipment ? weeklyConquest.reward.equipment : "Equipment - not set"}</p>
                      <div className="order-first flex size-16 shrink-0 items-center justify-center">
                        {equipmentRewardIcon ? (
                          <img src={equipmentRewardIcon} alt="" className="size-16 object-contain" style={{ imageRendering: "pixelated" }} />
                        ) : (
                          <Trophy className="size-9 text-muted-foreground/50" />
                        )}
                      </div>
                    </div>
                    <div className="rounded-md border border-border/60 bg-background/45 flex items-center gap-3 px-3 py-2.5">
                      <p className="text-base font-semibold text-foreground">{hasJobReward ? `${weeklyConquest!.reward.jobRank} - ${weeklyConquest!.reward.jobName}` : "Job reward - not set"}</p>
                      <div className="order-first flex size-16 shrink-0 items-center justify-center">
                        {hasJobReward ? (
                          <CharacterPreviewCanvas
                            jobName={weeklyConquest!.reward.jobName}
                            rank={weeklyConquest!.reward.jobRank}
                            variant={1}
                            equipState="right"
                            scale={2}
                            poseFrame={0}
                            label="Weekly conquest male job reward"
                            className="size-16 object-contain"
                          />
                        ) : (
                          <Trophy className="size-9 text-muted-foreground/50" />
                        )}
                      </div>
                    </div>
                    <div className="rounded-md border border-border/60 bg-background/45 flex items-center gap-3 px-3 py-2.5">
                      <p className="text-base font-semibold text-foreground">{weeklyConquest?.reward && weeklyConquest.reward.diamonds > 0 ? `${weeklyConquest.reward.diamonds.toLocaleString()} Diamonds` : "Diamonds - not set"}</p>
                      <div className="order-first flex size-16 shrink-0 items-center justify-center">
                        {diamondsIcon ? (
                          <img src={diamondsIcon} alt="" className="size-14 object-contain" style={{ imageRendering: "pixelated" }} />
                        ) : (
                          <Diamond className="size-9 text-muted-foreground/50" />
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                <section aria-label="Conquest targets" className="space-y-2">
                <h3 className="text-lg font-semibold">Conquest targets</h3>
                <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: Math.max(5, weeklyMonsterEntries.length) + 1 }).map((_, i) => {
                    if (i === Math.max(5, weeklyMonsterEntries.length)) {
                      return (
                        <div key="add-deployments" ref={deploymentBoxRef} className="sm:col-span-2 lg:col-span-1 rounded-md border border-border bg-card p-3">
                          <p className="mb-1 text-base font-semibold text-foreground">Add Deployments</p>
                          <div className="relative">
                            <Input
                              value={deploymentQuery}
                              onChange={(e) => {
                                setDeploymentQuery(e.target.value);
                                setDeploymentOpen(true);
                              }}
                              onFocus={() => setDeploymentOpen(true)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  if (filteredConquestDeployments.length > 0) addDeploymentFromSearch(filteredConquestDeployments[0].spawn);
                                }
                                if (e.key === "Escape") setDeploymentOpen(false);
                              }}
                              placeholder="Type area or level..."
                              className="h-11 text-base"
                            />
                            {deploymentOpen ? (
                              <div className="absolute z-20 top-full left-0 right-0 mt-1 rounded-md border border-border bg-popover shadow-lg max-h-48 overflow-y-auto">
                                {filteredConquestDeployments.length > 0 ? (
                                  filteredConquestDeployments.map(({ label, spawn }) => {
                                    const covered = isConquestAreaCovered(spawn);
                                    return (
                                      <button
                                        key={`${spawn.area}-${spawn.level}`}
                                        type="button"
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          addDeploymentFromSearch(spawn);
                                        }}
                                        className={`w-full text-left px-2.5 py-1.5 text-sm border-b border-border last:border-b-0 hover:bg-muted/50 transition-colors ${covered ? "text-emerald-400" : "text-foreground"}`}
                                      >
                                        <span className="inline-flex items-center gap-1.5">
                                          {covered ? <Check className="w-3 h-3" /> : <MapPin className="w-3 h-3 text-muted-foreground" />}
                                          {label}
                                        </span>
                                      </button>
                                    );
                                  })
                                ) : (
                                  <div className="px-2.5 py-2 text-xs text-muted-foreground">No matching deployments this week.</div>
                                )}
                              </div>
                            ) : null}
                          </div>
                          <p className="text-sm text-muted-foreground mt-1.5">Only deployments from this week&apos;s conquest are available.</p>
                          <p className="text-sm text-muted-foreground/70 mt-1">Covered: {coveredConquestAreas.length}</p>
                        </div>
                      );
                    }

                    const entry = weeklyMonsterEntries[i];
                    const mName = entry?.name;
                    const spawnSummaries = groupConquestSpawns(entry?.spawns ?? []);
                    const waterSpawn = mName ? waterSpawnLabel(mName) : null;
                    return mName ? (
                      <div key={i} className="min-w-0 rounded-md border border-border bg-card p-3 text-sm">
                        <div className="flex items-center gap-2">
                          <div className="flex size-14 shrink-0 items-center justify-center">
                            {entry.sprite?.src ? (
                              <img src={entry.sprite.src} alt={mName} className="h-full w-full object-contain" loading="lazy" style={{ imageRendering: "pixelated" }} />
                            ) : <Trophy className="w-4 h-4 text-muted-foreground/40" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/monsters?monster=${encodeURIComponent(mName)}`}
                              className="line-clamp-2 text-base font-semibold leading-snug text-foreground hover:text-primary underline-offset-2 hover:underline"
                            >
                              {mName}
                            </Link>
                            <p className="text-sm text-muted-foreground">Kills: {entry.count != null ? entry.count.toLocaleString() : "-"}</p>
                          </div>
                        </div>
                        {waterSpawn && (
                          <div className="mt-1.5">
                            <span className="inline-flex rounded bg-muted px-2 py-1.5 text-sm font-medium leading-tight text-muted-foreground">{waterSpawn}</span>
                            <div className="mt-1 flex items-center gap-2">
                              {/* The water atlas has two 48×23 frames. Show only the first tile. */}
                              <span className="inline-flex h-[23px] w-12 shrink-0 overflow-hidden">
                                <img src={`${import.meta.env.BASE_URL}world-assets/chip/mizu00.png`} alt="Water tile" title="Water tile" width={48} height={46} className="h-[46px] w-12 max-w-none [image-rendering:pixelated]" />
                              </span>
                              <img src={`${import.meta.env.BASE_URL}world-assets/chip/logbridge00.png`} alt="Log Bridge" title="Log Bridge" width={48} height={26} className="h-[26px] w-12 shrink-0 [image-rendering:pixelated]" />
                            </div>
                          </div>
                        )}
                        {spawnSummaries.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {spawnSummaries.map(([key, group]) => {
                              const expandedKey = `${mName}|${key}`;
                              const isExpanded = expandedSpawnGroups.includes(expandedKey);
                              return (
                                <div key={key} className="min-w-0 max-w-full">
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    onClick={() => setExpandedSpawnGroups((current) => (
                                      current.includes(expandedKey)
                                        ? current.filter((value) => value !== expandedKey)
                                        : [...current, expandedKey]
                                    ))}
                                    className="inline-flex max-w-full items-center gap-1 rounded bg-muted px-2 py-1.5 text-sm leading-tight text-muted-foreground transition-colors hover:text-foreground"
                                    title={`${group.area}, minimum level ${group.minLevel}. Tap to ${isExpanded ? "hide" : "show"} recorded spawn levels.`}
                                  >
                                    <span className="truncate font-medium">{group.area} Lv{group.minLevel}+</span>
                                    <ChevronDown className={`h-3 w-3 shrink-0 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                                  </button>
                                  {isExpanded && group.spawns.length > 0 ? (
                                    <div className="mt-1 grid grid-cols-2 gap-1">
                                      {group.spawns.map((spawn, spawnIndex) => (
                                        <button
                                          key={`${spawn.area}-${spawn.level}-${spawnIndex}`}
                                          type="button"
                                          onClick={() => toggleConquestArea(spawn)}
                                          className={`inline-flex min-w-0 items-center gap-1 rounded px-1 py-1 text-sm leading-tight transition-colors ${isConquestAreaCovered(spawn) ? "bg-emerald-500/15 text-emerald-300" : "bg-background/60 text-muted-foreground"}`}
                                          title={`${spawn.area} Lv${spawn.level}: ${isConquestAreaCovered(spawn) ? "marked as covered" : "tap to mark as covered"}`}
                                        >
                                          {isConquestAreaCovered(spawn) ? <Check className="h-3 w-3 shrink-0" /> : <MapPin className="h-3 w-3 shrink-0" />}
                                          <span className="truncate">Lv{spawn.level}</span>
                                        </button>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        ) : !waterSpawn && (
                          <div className="mt-1.5 rounded bg-background/30 px-1.5 py-1">
                            <p className="text-sm text-muted-foreground">No recorded spawn levels.</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div key={i} className="flex h-11 items-center gap-2 rounded-md border border-border bg-card p-3">
                        <div className="w-7 h-7 rounded-md border border-dashed border-border/50 flex items-center justify-center shrink-0">
                          <Trophy className="w-3.5 h-3.5 text-muted-foreground/20" />
                        </div>
                        <p className="text-xs text-muted-foreground/40">Slot {i + 1} - not set</p>
                      </div>
                    );
                  })}
                </div>
                </section>

                <Card className="overflow-hidden">
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-lg font-semibold">Weekly Conquest World Map</h3>
                      <div role="group" aria-label="Map terrain" className="inline-flex rounded-md border border-border p-0.5">
                        {([["restored", "Restored land"], ["wasteland", "Wasteland"]] as const).map(([mode, label]) => (
                          <button key={mode} type="button" aria-pressed={mapTerrainMode === mode}
                            onClick={() => setMapTerrainMode(mode)}
                            className={cn("rounded px-3 py-1.5 text-sm font-medium transition-colors", mapTerrainMode === mode
                              ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-muted")}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-2">
                    <div className="mb-2 rounded-lg border border-border bg-muted/10 p-2">
                      <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">Weekly Spawn Map</p>
                      <div className="flex flex-wrap items-start gap-2">
                        {weeklyMonsterEntries.map((entry, index) => {
                          const selected = !disabledMapMonsters.includes(entry.name);
                          const monsterStyle = weeklyMonsterStyles.get(entry.name) ?? {
                            color: FALLBACK_MONSTER_COLORS[index % FALLBACK_MONSTER_COLORS.length],
                            patternIndex: index,
                          };
                          const textColor = getReadableTextColor(monsterStyle.color);
                          return (
                            <button
                              key={entry.name}
                              type="button"
                              onClick={() => toggleMapMonster(entry.name)}
                              aria-pressed={selected}
                              className={cn(
                                "flex w-[86px] flex-col items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-semibold leading-tight transition-colors",
                                selected
                                  ? "border-primary/70 ring-1 ring-primary/40"
                                  : "border-border bg-muted/20 text-muted-foreground/80",
                              )}
                              style={selected ? { backgroundColor: monsterStyle.color, backgroundImage: getSelectorPatternBackground(monsterStyle), color: textColor } : undefined}
                            >
                              <span className="flex size-14 items-center justify-center">
                                {entry.monster?.icon ? (
                                  <img src={entry.monster.icon} alt="" className="h-full w-full object-contain" loading="lazy" style={{ imageRendering: "pixelated" }} />
                                ) : (
                                  <span className="flex h-full w-full items-center justify-center">
                                    <Trophy className="w-3.5 h-3.5 opacity-50" />
                                  </span>
                                )}
                              </span>
                              <span className="line-clamp-2 min-h-[1.5rem] break-words">
                                {entry.name}{entry.count ? ` (${entry.count})` : ""}
                              </span>
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => setShowLevelsOverlay((previous) => !previous)}
                          aria-pressed={showLevelsOverlay}
                          className={cn(
                            "flex w-[86px] flex-col items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-semibold leading-tight transition-colors min-h-[78px]",
                            showLevelsOverlay
                              ? "border-primary/70 bg-primary/25 text-primary ring-1 ring-primary/40"
                              : "border-border bg-muted/20 text-muted-foreground/80",
                          )}
                        >
                          <span className="inline-flex rounded-sm border border-current px-1 py-0.5 text-[10px]">123</span>
                          <span className="line-clamp-2 min-h-[1.5rem] break-words">Show levels</span>
                        </button>
                      </div>
                    </div>

                    <RuntimeWorldRenderTestPage
                      publicMode
                      initialZoom={0.28}
                      fitInitialCamera
                      conquestTerrainMode={mapTerrainMode}
                      showLevelOverlay={showLevelsOverlay}
                      hideNatureToggleButtons
                      dimUncoveredConquestAreas
                      conquestCoverageAreas={weeklyCoverageAreas}
                      initialNatureVisibility={{
                        terrain: false,
                        resources: false,
                        humans: false,
                        special: false,
                      }}
                    />
                  </CardContent>
                </Card>
            </div>}
          </div>
        )}
      </div>
    </div>
  );
}
