import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ThemedNumberInput } from "@/components/ui/themed-number-input";
import { getEntityHref } from "@/components/ka/entity-link";
import { EQUIPMENT_CATALOG } from "@/lib/generated-equipment-data";
import { localSharedData } from "@/lib/local-shared-data";
import { getEquipmentIcon } from "@/lib/equipment-icons";
import { useEquipmentIcons } from "@/hooks/use-equipment-icons";

type EquipmentCatalogItem = {
  name: string;
  type: number;
  rankLabel?: string;
  buyPrice?: number;
  requiredKairo?: string;
};

type StatOverride = Record<string, { base?: number; inc?: number }>;

type WeaponPreviewItem = {
  name: string;
  slot: string;
  rankLabel: string;
  buyPrice?: number;
  requiredKairo?: string;
  weaponType?: string;
  shopName: string;
  equipIcon?: string;
  statIcons: Record<string, string>;
  stats: Array<{
    name: string;
    base: number;
    inc: number;
  }>;
};

const GUIDE_PREVIEW_DIALOG_CLASS =
  "h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-none overflow-y-auto p-4 pt-12 sm:h-auto sm:max-h-[90vh] sm:w-full sm:max-w-[95vw] sm:p-6 xl:max-w-6xl";

const GUIDE_EQUIPMENT_STATS = [
  "HP",
  "MP",
  "Vigor",
  "Attack",
  "Defence",
  "Speed",
  "Luck",
  "Intelligence",
  "Dexterity",
  "Gather",
  "Move",
  "Heart",
];

const GUIDE_STAT_SHORT: Record<string, string> = {
  HP: "HP",
  MP: "MP",
  Vigor: "Vig",
  Attack: "Atk",
  Defence: "Def",
  Speed: "Spd",
  Luck: "Lck",
  Intelligence: "Int",
  Dexterity: "Dex",
  Gather: "Gth",
  Move: "Mov",
  Heart: "Hrt",
};

function normalizeEquipmentName(value: string) {
  return value
    .toLowerCase()
    .replace(/^[fsabcde]\s*\/\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function equipmentSlotFromType(rawType: number) {
  if (rawType === 11) return "Shield";
  if (rawType === 12) return "Armor";
  if (rawType === 13) return "Head";
  if (rawType === 14) return "Accessory";
  if (Number.isFinite(rawType) && rawType > 0) return "Weapon";
  return "";
}

function equipmentShopFromType(rawType: number) {
  if (rawType === 14) return "Accessory shop";
  if (rawType === 11 || rawType === 12 || rawType === 13) return "Armor shop";
  if (Number.isFinite(rawType) && rawType > 0) return "Weapon shop";
  return "Equipment shop";
}

function findEquipmentCatalogItem(search: string) {
  if (!search) return null;
  const catalog = EQUIPMENT_CATALOG as readonly EquipmentCatalogItem[];
  const exactSearch = search.toLowerCase().trim();
  const normalizedSearch = normalizeEquipmentName(search);
  return catalog.find((candidate) => candidate.name.toLowerCase() === exactSearch)
    ?? catalog.find((candidate) => normalizeEquipmentName(candidate.name) === normalizedSearch)
    ?? catalog.find((candidate) => normalizeEquipmentName(candidate.name).includes(normalizedSearch))
    ?? null;
}

function statAtLevel(base: number, inc: number, level: number) {
  return Math.round(base + (level - 1) * inc);
}

function buildWeaponPreviewItem(name: string, equipIcons?: Record<string, string>): WeaponPreviewItem | null {
  const item = findEquipmentCatalogItem(name);
  if (!item) return null;
  const shared = localSharedData as {
    overrides?: Record<string, StatOverride>;
    slotAssignments?: Record<string, string>;
    weaponTypes?: Record<string, string>;
    equipIcons?: Record<string, string>;
    statIcons?: Record<string, string>;
  };
  const overrides = shared.overrides?.[item.name] ?? {};
  const stats = GUIDE_EQUIPMENT_STATS
    .map((stat) => ({
      name: stat,
      base: overrides[stat]?.base ?? 0,
      inc: overrides[stat]?.inc ?? 0,
    }))
    .filter((stat) => stat.base !== 0 || stat.inc !== 0);

  return {
    name: item.name,
    slot: shared.slotAssignments?.[item.name] || equipmentSlotFromType(item.type),
    rankLabel: item.rankLabel ?? item.name.match(/^([FSABCDE])\s*\//i)?.[1]?.toUpperCase() ?? "",
    buyPrice: item.buyPrice,
    requiredKairo: item.requiredKairo,
    weaponType: shared.weaponTypes?.[item.name],
    shopName: equipmentShopFromType(item.type),
    equipIcon: getEquipmentIcon(equipIcons ?? shared.equipIcons, item.name),
    statIcons: shared.statIcons ?? {},
    stats,
  };
}

function WeaponPreviewDialog({
  item,
  open,
  onOpenChange,
}: {
  item: WeaponPreviewItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [level, setLevel] = useState(99);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (open) setLevel(99);
  }, [open, item?.name]);

  if (!item) return null;

  const setClampedLevel = (value: number) => {
    setLevel(Math.min(99, Math.max(1, Number.isFinite(value) ? Math.round(value) : 1)));
  };
  const statMap = new Map(item.stats.map((stat) => [stat.name, stat]));
  const visibleStats = GUIDE_EQUIPMENT_STATS.flatMap((statName) => {
    const stat = statMap.get(statName);
    if (!stat) return [];
    return [{
      name: statName,
      shortLabel: GUIDE_STAT_SHORT[statName] ?? statName,
      icon: item.statIcons[statName],
      base: stat.base,
      inc: stat.inc,
      value: statAtLevel(stat.base, stat.inc, level),
    }];
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={GUIDE_PREVIEW_DIALOG_CLASS}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1}>{item.name}</DialogTitle>
          <DialogDescription>
            Weapon stats shown at the selected level.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 sm:hidden">
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-start gap-3">
              {item.equipIcon ? (
                <img src={item.equipIcon} alt={item.name} className="h-12 w-12 rounded-md object-contain" />
              ) : (
                <span className="h-12 w-12 rounded-md border border-dashed border-border bg-muted/30" />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <div className="text-sm font-semibold leading-tight">{item.name}</div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex rounded-full border border-border bg-muted/40 px-2 py-1 font-medium text-foreground">
                    {item.weaponType || item.slot || "Weapon"}
                  </span>
                  {item.rankLabel ? <Badge variant="outline">Rank {item.rankLabel}</Badge> : null}
                  {item.buyPrice ? <Badge variant="outline">{item.buyPrice} copper</Badge> : null}
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-md border border-border bg-background/70 p-2">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Level</div>
                <div className="mt-2">
                  <ThemedNumberInput
                    value={level}
                    min={1}
                    max={99}
                    onValueChange={setClampedLevel}
                    className="h-9 w-full"
                    inputClassName="px-1"
                  />
                </div>
              </div>
              <div className="rounded-md border border-border bg-background/70 p-2">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Type</div>
                <div className="mt-2 text-sm font-medium leading-tight">{item.weaponType || item.slot || "Weapon"}</div>
              </div>
            </div>

            {item.requiredKairo ? (
              <div className="mt-2 rounded-md border border-border bg-background/70 px-3 py-2 text-xs text-muted-foreground">
                Exchange: <span className="font-medium text-foreground">{item.requiredKairo}</span>
              </div>
            ) : null}
          </div>

          {visibleStats.length ? (
            <div className="grid grid-cols-2 gap-2">
              {visibleStats.map((stat) => (
                <div key={stat.name} className="rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                    {stat.icon ? <img src={stat.icon} alt={stat.name} className="h-4 w-4 object-contain" /> : null}
                    <span>{stat.shortLabel}</span>
                  </div>
                  <div className="mt-2 text-lg font-semibold tabular-nums text-foreground">{stat.value}</div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
                    <div>
                      <div>Base</div>
                      <div className="font-medium tabular-nums text-foreground">{stat.base}</div>
                    </div>
                    <div>
                      <div>+/Lv</div>
                      <div className="font-medium tabular-nums text-foreground">{stat.inc}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
              No contributed stat data found for this equipment yet.
            </div>
          )}
        </div>

        <div className="hidden overflow-x-auto rounded-lg border border-border bg-card sm:block">
          <div className="min-w-[1060px]">
            <div className="grid grid-cols-[240px_78px_110px_repeat(12,minmax(58px,1fr))] items-stretch border-b border-border bg-muted/25 text-xs text-muted-foreground">
              <div className="px-4 py-3 font-medium">Name</div>
              <div className="px-2 py-3 text-center font-medium">Level</div>
              <div className="px-2 py-3 font-medium">Type</div>
              {GUIDE_EQUIPMENT_STATS.map((stat) => (
                <div key={stat} className="flex flex-col items-center gap-0.5 px-1 py-2 text-center">
                  {item.statIcons[stat] ? (
                    <img src={item.statIcons[stat]} alt={stat} className="h-4 w-4 object-contain" />
                  ) : (
                    <span className="text-[10px] font-semibold text-primary">{GUIDE_STAT_SHORT[stat] ?? stat}</span>
                  )}
                  <span className="text-[10px]">{GUIDE_STAT_SHORT[stat] ?? stat}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-[240px_78px_110px_repeat(12,minmax(58px,1fr))] items-center border-b border-border text-sm">
              <div className="flex min-w-0 items-center gap-2 px-4 py-3 font-semibold">
                {item.equipIcon ? (
                  <img src={item.equipIcon} alt={item.name} className="h-6 w-6 rounded object-contain" />
                ) : (
                  <span className="h-6 w-6 rounded border border-dashed border-border bg-muted/30" />
                )}
                <span className="truncate">{item.name}</span>
              </div>
              <div className="px-2 py-3">
                <ThemedNumberInput
                  value={level}
                  min={1}
                  max={99}
                  onValueChange={setClampedLevel}
                  className="h-9 w-[68px]"
                  inputClassName="px-1"
                />
              </div>
              <div className="px-2 py-3">
                <span className="inline-flex rounded-full border border-border bg-muted/40 px-2 py-1 text-[11px] font-medium">
                  {item.weaponType || item.slot || "Weapon"}
                </span>
              </div>
              {GUIDE_EQUIPMENT_STATS.map((statName) => {
                const stat = statMap.get(statName);
                const value = stat ? statAtLevel(stat.base, stat.inc, level) : 0;
                return (
                  <div
                    key={statName}
                    className={`px-1 py-3 text-center text-xs tabular-nums ${
                      stat ? "font-semibold text-foreground" : "text-destructive"
                    }`}
                  >
                    {stat ? value : "-"}
                  </div>
                );
              })}
            </div>

            {item.stats.length ? (
              <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 lg:grid-cols-6">
                {item.stats.map((stat) => (
                  <div key={stat.name} className="rounded-md border border-border bg-background/70 px-2 py-2">
                    <div className="flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
                      {item.statIcons[stat.name] ? <img src={item.statIcons[stat.name]} alt={stat.name} className="h-3 w-3 object-contain" /> : null}
                      {stat.name}
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-center">
                      <div>
                        <div className="text-[9px] text-muted-foreground/70">Base</div>
                        <div className="text-sm font-medium tabular-nums">{stat.base}</div>
                      </div>
                      <div>
                        <div className="text-[9px] text-muted-foreground/70">+/Lv</div>
                        <div className="text-sm font-medium tabular-nums">{stat.inc}</div>
                      </div>
                      <div>
                        <div className="text-[9px] text-muted-foreground/70">Lv {level}</div>
                        <div className="text-sm font-semibold text-primary tabular-nums">{statAtLevel(stat.base, stat.inc, level)}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 text-sm text-muted-foreground">No contributed stat data found for this equipment yet.</div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {item.rankLabel ? <Badge variant="outline">Rank {item.rankLabel}</Badge> : null}
          {item.buyPrice ? <Badge variant="outline">{item.buyPrice} copper</Badge> : null}
          {item.requiredKairo ? <Badge variant="outline">Exchange: {item.requiredKairo}</Badge> : null}
          <Badge variant="outline">{item.shopName}</Badge>
        </div>

        <Link href={getEntityHref("equipment", item.name) ?? `/equipment-stats?search=${encodeURIComponent(item.name)}`}>
          <Button variant="outline" className="w-full">Open Full Equipment Page</Button>
        </Link>
      </DialogContent>
    </Dialog>
  );
}

export default function GachaWeaponPreview({ name, onClose }: { name: string; onClose: () => void }) {
  const icons = useEquipmentIcons();
  const item = buildWeaponPreviewItem(name, icons);
  if (!item) {
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogContent>
          <DialogHeader><DialogTitle>{name}</DialogTitle><DialogDescription>Equipment details</DialogDescription></DialogHeader>
          <Button asChild variant="outline"><Link href={getEntityHref("equipment", name) ?? "/equipment-stats"}>Open equipment page</Link></Button>
        </DialogContent>
      </Dialog>
    );
  }
  return <WeaponPreviewDialog item={item} open onOpenChange={(open) => { if (!open) onClose(); }} />;
}
