/** One local Python combat session, kept alive across the builder → replay route change. */
import { parseBattleReplayResult, type BattleReplayResult } from "./battle-replay-result";

type WorkerReply = { id: number; replay?: string; error?: string };

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, { resolve: (value: string) => void; reject: (error: Error) => void }>();
let active = false;
let currentReplay: BattleReplayResult | undefined;

function sessionWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("../workers/browser-battle.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (data.error) request.reject(new Error(data.error));
    else if (data.replay) request.resolve(data.replay);
    else request.reject(new Error("The browser combat worker returned no replay."));
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || "The browser combat worker failed.");
    for (const request of pending.values()) request.reject(error);
    pending.clear();
    active = false;
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function request(action: "start" | "advance" | "use-item", payload: Record<string, unknown>): Promise<string> {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    sessionWorker().postMessage({ id, action, ...payload });
  });
}

export async function startBrowserBattle(scenarioJson: string): Promise<string> {
  active = false;
  const replay = await request("start", { scenarioJson });
  const parsed = parseBattleReplayResult(JSON.parse(replay));
  if (!parsed.result || parsed.issues.length) throw new Error(parsed.issues.join("; ") || "Invalid initial replay");
  currentReplay = parsed.result;
  active = true;
  return replay;
}

export function browserBattleActive(): boolean {
  return active;
}

export function currentBrowserBattleReplay(): BattleReplayResult | undefined {
  return active ? currentReplay : undefined;
}

function mergeUpdate(payload: string) {
  const { keepEvents, fromTick, replay } = JSON.parse(payload);
  const base = currentReplay;
  if (!base || !Number.isSafeInteger(keepEvents) || keepEvents < 0 || keepEvents > base.events.length ||
      !Number.isSafeInteger(fromTick) || (keepEvents && base.events[keepEvents - 1].tick >= fromTick) ||
      (keepEvents < base.events.length && base.events[keepEvents].tick < fromTick)) {
    throw new Error("Battle update does not match the displayed history");
  }
  const { result, issues } = parseBattleReplayResult(replay);
  if (!result || issues.length) throw new Error(issues.join("; ") || "Invalid battle update");
  if (result.events.some(event => event.tick < fromTick ||
      (keepEvents > 0 && event.seq <= base.events[keepEvents - 1].seq))) {
    throw new Error("Battle update overlaps preserved events");
  }
  result.events = base.events.slice(0, keepEvents).concat(result.events);
  currentReplay = result;
  return { base, fromTick: fromTick as number, result };
}

export async function advanceBrowserBattle(ticks = 100) {
  return mergeUpdate(await request("advance", { ticks }));
}

export async function useBrowserBattleItem(item: string, tick: number) {
  return mergeUpdate(await request("use-item", { item, tick }));
}
