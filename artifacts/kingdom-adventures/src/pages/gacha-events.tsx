import { ProgressiveListMore } from "@/components/ui/progressive-list-more";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { RankBadge } from "@/components/ka/badges";
import { EntityLink } from "@/components/ka/entity-link";
import { ReferenceTable, referenceSelectClass } from "@/components/ka/reference-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KA_RANK_BADGE_CLASS } from "@/design-system/category-styles";
import {
  activeGachaWindow, calendarDate, calendarKey, GACHA_CATEGORIES, GACHA_EVENT_CATEGORIES,
  gachaMonth, gachaWindowKey, gachaWindowStatus, nextGachaWindow,
  type CalendarDate, type GachaCategory, type GachaWindow,
} from "@/game-data/gacha-rotation";
import {
  diamondDrawPrice, FRIEND_CATEGORY_CHANCE, friendPool, GACHA_RANKS, GACHA_SINGLE_DIAMONDS,
  gachaPool, gachaPrize, gachaPrizeName, PRIZE_CATEGORIES, type GachaPrize, type PrizeCategory,
} from "@/game-data/gacha-prizes";
import { JOB_CENTER_DIAMOND_DISCOUNT_PER_GUIDE } from "@/game-data/job-center";
import { PLAYER_VALUABLES } from "@/game-data/player-valuables";
import { getItemIcon } from "@/lib/equipment-icons";
import { getOffsetAdjustedNow, useEventHourOffset } from "@/lib/event-time";
import { cn } from "@/lib/utils";

const WeaponPreview = lazy(() => import("@/components/ka/gacha-weapon-preview"));
const numberFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const percentageFormat = new Intl.NumberFormat("en", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const monthFormat = new Intl.DateTimeFormat("en", { month: "long" });
const months = Array.from({ length: 12 }, (_, index) => monthFormat.format(new Date(2026, index, 1)));
const diamondGuide = PLAYER_VALUABLES.find((valuable) => valuable.key === "diamond-guide");
const guideDiscount = JOB_CENTER_DIAMOND_DISCOUNT_PER_GUIDE;
const diamond = getItemIcon("Diamonds");
const ticketNames: Record<GachaCategory, string> = {
  jobs: "Job Trade Ticket",
  equipment: "Equipment Trade Ticket",
  facilities: "Facility Trade Ticket",
  items: "Item Trade Ticket",
  friends: "Friend Trade Ticket",
};
const standardTitle: Record<GachaCategory, string> = {
  jobs: "Standard Job Pool",
  equipment: "Standard Equipment Pool",
  facilities: "Standard Facility Pool",
  items: "Standard Item Pool",
  friends: "Friend Draw",
};
const categoryOrder = [...PRIZE_CATEGORIES, "friends"] as const;
const panelClass = "min-w-0 rounded-xl border border-border bg-card";
const artClass = "shrink-0 object-contain [image-rendering:pixelated]";
const headingClass = "font-serif text-xl font-bold tracking-tight sm:text-2xl";

type Selection = { category: GachaCategory; window?: GachaWindow };
const defaultSelection: Selection = { category: "jobs" };

function isEventCategory(category: GachaCategory): category is GachaWindow["category"] {
  return category !== "items" && category !== "friends";
}

function parseCalendarKey(value: string): CalendarDate {
  const [year, month, day] = value.split("-").map(Number);
  return { year, month, day };
}

function formatDay(date: CalendarDate) {
  return dayFormat.format(new Date(date.year, date.month - 1, date.day));
}

function formatWindow(window: GachaWindow) {
  const start = formatDay(window.start);
  const end = formatDay(window.end);
  return start === end ? start : `${start}–${end}`;
}

function prizeImage(category: GachaCategory, prize?: GachaPrize) {
  if (!prize) return getItemIcon(ticketNames[category]);
  if (category === "jobs") return `/gacha/job-portraits/${prize.id}.png`;
  if (category === "equipment") return `/website_icons/equipment/equip_${String(prize.id).padStart(3, "0")}.png`;
  if (category === "items") return getItemIcon(prize.name);
  return prize.artwork;
}

function PrizeArt({ category, prize, className }: { category: GachaCategory; prize?: GachaPrize; className?: string }) {
  const src = prizeImage(category, prize);
  return src ? <img src={src} alt="" className={cn("size-7", artClass, className)} /> : null;
}

function OverviewEvent({ window, active = false, selected, onOpen }: {
  window: GachaWindow; active?: boolean; selected: boolean; onOpen: () => void;
}) {
  const { category, banner } = window;
  const art = gachaPrize(category, banner.featured[0]);
  return (
    <button
      type="button" onClick={onOpen} aria-pressed={selected}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg border border-border bg-background/60 px-2 py-1 text-left hover:border-primary focus-visible:ring-2 focus-visible:ring-ring sm:px-3 sm:py-2",
        active && "border-emerald-500/45 bg-emerald-500/10 py-2",
        selected && "border-primary",
      )}
    >
      <PrizeArt category={category} prize={art} className={active ? "size-9 sm:size-10" : "size-7"} />
      <span className="min-w-0 flex-1">
        <span className={cn("block font-semibold", active && "text-base")}>{banner.title}</span>
        <span className="block text-xs text-muted-foreground">{GACHA_CATEGORIES[category]} · {formatWindow(window)}</span>
      </span>
      {active ? <span className="flex items-center whitespace-nowrap text-xs font-semibold text-emerald-800 dark:text-emerald-200">View prizes <ChevronRight className="size-3" aria-hidden="true" /></span>
        : <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
    </button>
  );
}

function DiamondCost({ category, pool, guideCount, onGuideCount }: {
  category: PrizeCategory;
  pool: ReturnType<typeof gachaPool>;
  guideCount: number;
  onGuideCount: (count: number) => void;
}) {
  const ranks = GACHA_RANKS.filter((rank) => pool.ranks[rank]);
  const [goal, setGoal] = useState<string>(ranks[0] ?? "A");
  const [expanded, setExpanded] = useState(false);
  const price = diamondDrawPrice(GACHA_SINGLE_DIAMONDS[category], guideCount, guideDiscount);
  const tenPrice = diamondDrawPrice(GACHA_SINGLE_DIAMONDS[category] * 10, guideCount, guideDiscount);
  const selectedRank = ranks.find((rank) => rank === goal);
  const probability = selectedRank
    ? pool.ranks[selectedRank] ?? 0 : pool.odds.find(([id]) => String(id) === goal)?.[1] ?? 0;
  return (
    <section aria-labelledby="gacha-diamond-cost" className="space-y-2 rounded-lg border border-border bg-background/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="gacha-diamond-cost" className="font-semibold">Diamond cost</h3>
        {diamondGuide && (
          <label className="flex flex-wrap items-center gap-1.5 text-sm">
            <img src={diamondGuide.iconSrc} alt="" className={cn("size-5", artClass)} />
            Diamond Guides
            <select className={referenceSelectClass} value={guideCount} onChange={(event) => onGuideCount(Number(event.target.value))}>
              {Array.from({ length: diamondGuide.variantCount + 1 }, (_, count) => (
                <option key={count} value={count}>{count} / {diamondGuide.variantCount} · {count * guideDiscount}% off</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div aria-live="polite" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {([[1, price], [10, tenPrice]] as const).map(([draws, cost]) => (
          <span key={draws} className="flex items-center gap-1.5">
            <strong className="tabular-nums text-primary">{numberFormat.format(cost)}</strong>
            {diamond && <img src={diamond} alt="diamonds" className={cn("size-4", artClass)} />}
            <span className="text-muted-foreground">{draws} {draws === 1 ? "draw" : "draws"}</span>
          </span>
        ))}
      </div>
      <Button type="button" variant="outline" size="sm" className="sm:hidden" aria-controls="gacha-estimate" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        Estimate a prize cost
      </Button>
      <div id="gacha-estimate" className={cn("space-y-1.5 border-t border-border pt-2 sm:block", !expanded && "hidden")}>
        <label className="flex items-center gap-2 text-sm">
          Target
          <select className={cn(referenceSelectClass, "min-w-0 flex-1")} value={goal} onChange={(event) => setGoal(event.target.value)}>
            <optgroup label="Ranks">
              {ranks.map((rank) => <option value={rank} key={rank}>Any {rank}-rank prize</option>)}
            </optgroup>
            <optgroup label="Individual prizes">
              {pool.odds.map(([id]) => {
                const prize = gachaPrize(category, id);
                return <option value={id} key={id}>{gachaPrizeName(prize)} ({prize.rank})</option>;
              })}
            </optgroup>
          </select>
        </label>
        {probability > 0 && <p aria-live="polite" className="text-xs text-muted-foreground">
          Average to get it once · <strong className="text-primary">{numberFormat.format(price / probability)}</strong> diamonds using single draws without tickets
        </p>}
      </div>
    </section>
  );
}

export default function GachaEventsPage() {
  const [offset] = useEventHourOffset();
  const [gameClock, setGameClock] = useState(() => calendarKey(calendarDate(getOffsetAdjustedNow(new Date(), offset))));
  const [dateOverride, setDateOverride] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [monthOverride, setMonthOverride] = useState<number>();
  const [guides, setGuides] = useState(0);
  const [friendCategory, setFriendCategory] = useState<PrizeCategory>("jobs");
  const [search, setSearch] = useState("");
  const [rankFilter, setRankFilter] = useState("");
  const [visible, setVisible] = useState(8);
  const [weaponPreview, setWeaponPreview] = useState<string | null>(null);
  const poolTitleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const refresh = () => setGameClock(calendarKey(calendarDate(getOffsetAdjustedNow(new Date(), offset))));
    refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => window.clearInterval(timer);
  }, [offset]);

  const dateKey = dateOverride || gameClock;
  const date = parseCalendarKey(dateKey);
  const overview = useMemo(() => {
    const reference = parseCalendarKey(dateKey);
    const active = GACHA_EVENT_CATEGORIES.flatMap((category) => activeGachaWindow(category, reference) ?? []);
    const upcoming = GACHA_EVENT_CATEGORIES.flatMap((category) => nextGachaWindow(category, reference) ?? [])
      .sort((a, b) => calendarKey(a.start).localeCompare(calendarKey(b.start)));
    return { active, upcoming };
  }, [dateKey]);

  const { category, window: selectedWindow } = selection ?? (overview.active[0]
    ? { category: overview.active[0].category, window: overview.active[0] } : defaultSelection);
  const month = monthOverride ?? selectedWindow?.start.month ?? date.month;
  const year = selectedWindow?.start.year ?? date.year;
  const events = useMemo(() => isEventCategory(category) ? gachaMonth(category, year, month) : [], [category, year, month]);
  const prizeCategory = category === "friends" ? friendCategory : category;
  const pool = category === "friends" ? friendPool(friendCategory, date) : gachaPool(category, selectedWindow?.banner.id);
  const share = category === "friends" ? FRIEND_CATEGORY_CHANCE : 1;
  const poolTitle = selectedWindow?.banner.title ?? standardTitle[category];
  const status = selectedWindow ? gachaWindowStatus(selectedWindow, date) : null;
  const statusLabel = status === "active" ? "Active event" : status === "past" ? "Past event" : "Upcoming event";
  const selectedKey = selectedWindow && gachaWindowKey(selectedWindow);
  const query = search.trim().toLowerCase();
  const filtered = pool.odds.filter(([id]) => {
    const prize = gachaPrize(prizeCategory, id);
    return (!rankFilter || prize.rank === rankFilter) && (!query || prize.name.toLowerCase().includes(query));
  });

  function resetFilters() {
    setSearch("");
    setRankFilter("");
    setVisible(8);
  }

  function openPool(next: Selection) {
    setSelection(next);
    setMonthOverride(undefined);
    resetFilters();
    requestAnimationFrame(() => poolTitleRef.current?.focus());
  }

  function selectDate(value: string) {
    setDateOverride(value);
    setMonthOverride(undefined);
    const reference = parseCalendarKey(value || gameClock);
    setSelection({ category, window: isEventCategory(category) ? activeGachaWindow(category, reference) : undefined });
    resetFilters();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-3 px-3 py-4 sm:space-y-4 sm:px-4 sm:py-6">
      <header className="relative isolate flex min-h-24 items-center overflow-hidden rounded-xl border border-purple-400/25 bg-[#211927] px-4 py-3 text-white sm:min-h-36 sm:px-7">
        <img src="/homepage-artwork/gacha-casino-v1.png" alt="" className="absolute inset-y-0 right-0 -z-20 h-full w-full object-cover object-[58%_47%] opacity-80 sm:w-3/4" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#211927] via-[#211927]/80 to-[#211927]/0" />
        <div>
          <h1 className="font-serif text-4xl font-bold tracking-tight sm:text-5xl">Gacha Events</h1>
          <p className="mt-1 text-sm text-purple-50/90">Prize pools, odds, and diamond costs</p>
        </div>
      </header>

      <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <section aria-labelledby="gacha-active" className={cn(panelClass, "space-y-2 border-emerald-500/50 bg-emerald-500/5 p-2.5 sm:p-3")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="gacha-active" className={cn(headingClass, "text-emerald-800 dark:text-emerald-200")}>
                {dateKey === gameClock ? "Active now" : `Active on ${formatDay(date)}`}
              </h2>
              <div className="flex items-center gap-1.5">
                <label className="flex items-center gap-1.5 text-xs">
                  Game date
                  <input type="date" className={cn(referenceSelectClass, "h-8 min-w-0 px-1.5")} value={dateKey}
                    onChange={(event) => selectDate(event.target.value)} />
                </label>
                {dateKey !== gameClock && <Button type="button" variant="ghost" size="sm" className="h-8 px-1.5" onClick={() => selectDate("")}>Today</Button>}
              </div>
            </div>
            {overview.active.length === 0 && <p className="text-sm text-muted-foreground">No special events active.</p>}
            <div className="grid gap-1.5">
              {overview.active.map((window) => <OverviewEvent key={gachaWindowKey(window)} window={window} active
                selected={selectedKey === gachaWindowKey(window)} onOpen={() => openPool({ category: window.category, window })} />)}
            </div>
          </section>

          <section aria-labelledby="gacha-standard" className="space-y-2">
            <h2 id="gacha-standard" className={headingClass}>Standard pools</h2>
            <div className="grid grid-cols-2 gap-1.5 min-[366px]:grid-cols-3 lg:grid-cols-5">
              {categoryOrder.map((key) => (
                <button key={key} type="button" aria-pressed={category === key && !selectedWindow}
                  className={cn(panelClass, "min-h-14 px-2 py-1.5 text-left hover:border-primary focus-visible:ring-2 focus-visible:ring-ring",
                    category === key && !selectedWindow && "border-primary bg-primary/10")}
                  onClick={() => openPool({ category: key })}>
                  <span className="flex items-center gap-1 text-[13px] font-semibold text-primary">
                    <PrizeArt category={key} prize={key === "facilities" ? gachaPrize(key, 98) : key === "equipment" ? gachaPrize(key, 172) : undefined} className="size-5" />
                    {GACHA_CATEGORIES[key]}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {key === "friends" ? "Year-round" : `${gachaPool(key).odds.length} prizes`}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>

        <section aria-labelledby="gacha-upcoming" className={cn(panelClass, "space-y-2 p-2.5 sm:p-3")}>
          <h2 id="gacha-upcoming" className={headingClass}>Upcoming events</h2>
          <div className="grid gap-1.5">
            {overview.upcoming.map((window) => <OverviewEvent key={gachaWindowKey(window)} window={window}
              selected={selectedKey === gachaWindowKey(window)} onOpen={() => openPool({ category: window.category, window })} />)}
          </div>
        </section>
      </div>

      <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1fr)_minmax(245px,31%)]">
        <section aria-labelledby="gacha-pool-title" className={panelClass}>
          <div className="space-y-2 p-3 sm:p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className={cn("text-xs font-semibold text-primary", status === "active" && "text-emerald-800 dark:text-emerald-200")}>
                  {selectedWindow ? `${statusLabel} · ${GACHA_CATEGORIES[category]}` : GACHA_CATEGORIES[category]}
                </div>
                <h2 ref={poolTitleRef} id="gacha-pool-title" tabIndex={-1} className={cn(headingClass, "mt-0.5 scroll-mt-20 focus:outline-none")}>{poolTitle}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {selectedWindow ? formatWindow(selectedWindow) : category === "friends"
                    ? "Chance shown out of all Friend Draw results"
                    : category === "items" ? "Available year-round" : "Available between special events"}
                </p>
              </div>
              {category === "facilities" && <PrizeArt category="facilities" className="size-12 sm:size-[51px]" />}
            </div>
            <div className="flex flex-wrap gap-1.5" aria-label="Chance by rank">
              {GACHA_RANKS.map((rank) => {
                const chance = pool.ranks[rank];
                return chance ? <Badge key={rank} variant="outline" className={cn("gap-1 px-2 py-0.5 tabular-nums", KA_RANK_BADGE_CLASS[rank])}>
                  {rank} {percentageFormat.format(chance * share)}
                </Badge> : null;
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {selectedWindow && <Button type="button" variant="outline" size="sm" onClick={() => openPool({ category })}>View standard pool</Button>}
              {isEventCategory(category) && <a className="font-medium text-primary underline-offset-2 hover:underline md:hidden" href="#gacha-schedule">View event schedule</a>}
            </div>
            {category === "friends" ? <p className="text-sm text-muted-foreground">1 Friend Trade Ticket per draw</p> :
              <DiamondCost key={`${category}:${selectedWindow?.banner.id ?? 0}`} category={category} pool={pool} guideCount={guides} onGuideCount={setGuides} />}

            <div className="flex flex-wrap gap-2">
              <Input type="search" value={search} placeholder="Search prizes" aria-label="Search prizes" className="min-w-28 flex-1"
                onChange={(event) => { setSearch(event.target.value); setVisible(8); }} />
              <select aria-label="Filter by rank" value={rankFilter} className={referenceSelectClass}
                onChange={(event) => { setRankFilter(event.target.value); setVisible(8); }}>
                <option value="">All ranks</option>
                {GACHA_RANKS.filter((rank) => pool.ranks[rank]).map((rank) => <option key={rank} value={rank}>{rank}</option>)}
              </select>
              {category === "friends" && <select aria-label="Friend draw prize category" value={friendCategory} className={referenceSelectClass}
                onChange={(event) => { setFriendCategory(event.target.value as PrizeCategory); resetFilters(); }}>
                {PRIZE_CATEGORIES.map((key) => <option key={key} value={key}>{GACHA_CATEGORIES[key]}</option>)}
              </select>}
            </div>
          </div>
          <ReferenceTable label={`${poolTitle} prizes`} compact tableClassName="[&_th]:px-2 [&_td]:px-2 sm:[&_th]:px-3 sm:[&_td]:px-3">
            <thead>
              <tr><th scope="col">Prize</th><th scope="col">Rank</th><th scope="col" className="text-right">Chance per draw</th></tr>
            </thead>
            <tbody>
              {filtered.slice(0, visible).map(([id, chance]) => {
                const prize = gachaPrize(prizeCategory, id);
                const name = gachaPrizeName(prize);
                return (
                  <tr key={id}>
                    <th scope="row" className="whitespace-normal">
                      <span className="flex items-center gap-1.5 sm:gap-2">
                        <PrizeArt category={prizeCategory} prize={prize} className={prizeCategory === "facilities" ? "h-9 w-10" : undefined} />
                        {prizeCategory === "equipment" ? <button type="button" className="text-left text-primary hover:underline" onClick={() => setWeaponPreview(prize.name)}>{name}</button>
                          : prizeCategory === "jobs" || prizeCategory === "facilities" ? <EntityLink type={prizeCategory === "jobs" ? "job" : "facility"} name={name}>{name}</EntityLink> : name}
                        {prize.quantity > 1 && <span className="whitespace-nowrap text-muted-foreground">×{prize.quantity}</span>}
                      </span>
                    </th>
                    <td><RankBadge rank={prize.rank} /></td>
                    <td className="text-right font-semibold tabular-nums text-primary">{percentageFormat.format(chance * share)}</td>
                  </tr>
                );
              })}
              {filtered.length === 0 && <tr><td colSpan={3}>No matching prizes.</td></tr>}
            </tbody>
          </ReferenceTable>
          <div className="flex flex-wrap items-center gap-2 p-3 text-sm text-muted-foreground">
            <span>{Math.min(visible, filtered.length)} of {filtered.length} prizes</span>
            {visible < filtered.length && <ProgressiveListMore visibleCount={visible} totalCount={filtered.length} variant="outline" size="sm" onMore={() => setVisible((count) => count + 24)}>Show more</ProgressiveListMore>}
          </div>
        </section>

        <section id="gacha-schedule" aria-labelledby="gacha-schedule-title" className={cn(panelClass, "scroll-mt-20")}>
          <div className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div>
              <h2 id="gacha-schedule-title" className={headingClass}>Event schedule</h2>
              <p className="text-sm text-muted-foreground">{GACHA_CATEGORIES[category]}</p>
            </div>
            {isEventCategory(category) && <select aria-label="Calendar month" className={referenceSelectClass} value={month}
              onChange={(event) => setMonthOverride(Number(event.target.value))}>
              {months.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
            </select>}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {events.map((window) => {
              const { banner } = window;
              const key = gachaWindowKey(window);
              return (
                <button type="button" key={key} aria-pressed={selectedKey === key}
                  className={cn("flex w-full items-center gap-2 border-t border-border p-3 text-left hover:bg-accent/70 focus-visible:bg-accent", selectedKey === key && "bg-accent")}
                  onClick={() => openPool({ category: window.category, window })}>
                  <PrizeArt category={window.category} prize={gachaPrize(window.category, banner.featured[0])} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{banner.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatWindow(window)}{gachaWindowStatus(window, date) === "active" && <span className="font-semibold text-emerald-800 dark:text-emerald-200"> · Active</span>}
                      {banner.sRate > 0 && ` · ${percentageFormat.format(banner.sRate)} S-rank`}
                    </span>
                  </span>
                </button>
              );
            })}
            {events.length === 0 && <p className="border-t border-border p-3 text-sm text-muted-foreground">
              {isEventCategory(category) ? "No events scheduled this month." : "This pool runs year-round."}
            </p>}
          </div>
        </section>
      </div>
      {weaponPreview && <Suspense fallback={null}><WeaponPreview name={weaponPreview} onClose={() => setWeaponPreview(null)} /></Suspense>}
    </div>
  );
}
