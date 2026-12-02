import raw from "./native-gacha-rotation.json";
import { eventClockDateToLocalDate } from "../lib/event-time";

export const GACHA_CATEGORIES = {
  jobs: "Jobs",
  equipment: "Equipment",
  facilities: "Facilities",
  items: "Items",
  friends: "Friend Draw",
} as const;
export type GachaCategory = keyof typeof GACHA_CATEGORIES;
export const GACHA_EVENT_CATEGORIES = ["jobs", "equipment", "facilities"] as const;
export type GachaEventCategory = typeof GACHA_EVENT_CATEGORIES[number];

export type CalendarDate = { year: number; month: number; day: number };
type RotationRow = {
  id: number;
  reminderId: string;
  title: string;
  poolLabel: string;
  month: number;
  startDay: number;
  endDay: number;
  featured: readonly number[];
  sRate: number;
};
export type GachaWindow = {
  category: GachaEventCategory;
  banner: RotationRow;
  start: CalendarDate;
  end: CalendarDate;
};

const rotation: Record<GachaEventCategory, readonly RotationRow[]> = raw.rotation;
export const FACILITY_GACHA_ROTATION = rotation.facilities;

export function calendarDate(date: Date): CalendarDate {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

export function calendarKey(date: CalendarDate) {
  return `${date.year.toString().padStart(4, "0")}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

function dayNumber(date: CalendarDate) {
  return date.year * 10000 + date.month * 100 + date.day;
}

export function gachaWindowKey(window: GachaWindow) {
  return `${window.category}:${calendarKey(window.start)}`;
}

export function gachaWindowStatus(window: GachaWindow, date: CalendarDate) {
  const day = dayNumber(date);
  if (day < dayNumber(window.start)) return "upcoming";
  if (day > dayNumber(window.end)) return "past";
  return "active";
}

export function gachaMonth(category: GachaEventCategory, year: number, month: number): GachaWindow[] {
  const rows = rotation[category].filter((banner) => banner.month === month);
  const lastDay = new Date(year, month, 0).getDate();
  const windows: GachaWindow[] = [];
  for (let day = 1; day <= lastDay; day += 1) {
    // The last matching table row takes precedence when banners overlap.
    const banner = rows.findLast((row) => row.startDay <= day && day <= row.endDay);
    if (!banner) continue;
    const previous = windows.at(-1);
    if (previous?.banner === banner && previous.end.day === day - 1) {
      previous.end.day = day;
    } else {
      windows.push({ category, banner, start: { year, month, day }, end: { year, month, day } });
    }
  }
  return windows;
}

export function activeGachaWindow(category: GachaEventCategory, date: CalendarDate) {
  return gachaMonth(category, date.year, date.month).find((window) => gachaWindowStatus(window, date) === "active");
}

export function nextGachaWindow(category: GachaEventCategory, date: CalendarDate) {
  for (let offset = 0; offset < 12; offset += 1) {
    const month = calendarDate(new Date(date.year, date.month - 1 + offset, 1));
    const next = gachaMonth(category, month.year, month.month)
      .find((window) => gachaWindowStatus(window, date) === "upcoming");
    if (next) return next;
  }
  return undefined;
}

// Keep existing reminder IDs so saved subscriptions refer to the same event.
export type GachaEvent = {
  id: string;
  kind: "jobs" | "facilities" | "weapons" | "items";
  weaponRank?: "S";
  title: string;
  poolLabel: string;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
  notes?: string;
};

export const ALL_GACHA_EVENTS: GachaEvent[] = GACHA_EVENT_CATEGORIES.flatMap((category) =>
  Array.from({ length: 12 }, (_, index) => gachaMonth(category, 2028, index + 1)).flat().map(({ banner, start, end }) => ({
    id: banner.reminderId,
    kind: category === "equipment" ? "weapons" : category,
    weaponRank: category === "equipment" && banner.sRate > 0 ? "S" : undefined,
    title: banner.title,
    poolLabel: banner.poolLabel,
    startMonth: start.month,
    startDay: start.day,
    endMonth: end.month,
    endDay: end.day,
  })),
);

export function buildGachaEventWindow(event: GachaEvent, year: number, offset: number) {
  return {
    startAt: eventClockDateToLocalDate(new Date(year, event.startMonth - 1, event.startDay), offset),
    endAt: eventClockDateToLocalDate(new Date(year, event.endMonth - 1, event.endDay, 23, 59, 59, 999), offset),
  };
}
