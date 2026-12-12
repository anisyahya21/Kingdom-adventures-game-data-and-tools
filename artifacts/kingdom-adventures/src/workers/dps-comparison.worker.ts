import benchmark from "@/game-data/dps-benchmark.json";
import { MAX_COMPARISON_HERBS } from "@/lib/dps-comparison-policy";
import type { TrialRequest, TrialResponse } from "@/lib/dps-comparison";

type Engine = { memory: WebAssembly.Memory; reserve(n: number): number; setup(): number; fight(a: number, b: number): bigint };
async function load() {
  const response = await fetch(new URL(import.meta.env.BASE_URL + "dps-05233abe3414.wasm", self.location.origin));
  if (!response.ok) throw Error("Could not load comparison engine");
  let engine: Engine;
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {
    wasi_snapshot_preview1: {
      random_get(p: number, n: number) {
        crypto.getRandomValues(new Uint8Array(engine.memory.buffer, p, n));
        return 0;
      },
      environ_get: () => 0,
      environ_sizes_get(a: number, b: number) {
        const view = new DataView(engine.memory.buffer);
        view.setUint32(a, 0, true); view.setUint32(b, 0, true);
        return 0;
      },
      fd_write: () => 8,
      proc_exit() { throw Error("Simulation stopped"); },
    },
  });
  engine = instance.exports as unknown as Engine;
  return engine;
}

let loading: Promise<Engine> | undefined;
export function runSample(engine: Engine, { input, encounter, start, end, herbs = 0 }: TrialRequest): TrialResponse {
  if (start < 0 || end <= start || end > benchmark.seeds.length) throw Error("Invalid sample range");
  if (!Number.isInteger(herbs) || herbs < 0 || herbs > MAX_COMPARISON_HERBS) throw Error("Invalid Holy Herb limit");
  // The engine latches the trigger from the MP watch list. Never watch the free-MP healer for this policy.
  const triggers = herbs ? [input.unit.name] : [];
  const scenario = { ...benchmark.scenario, encounterId: encounter, expectedStats: input.expectedStats,
    holyHerbMaxUses: herbs, holyHerbStock: herbs, holyHerbTriggerUnits: triggers,
    mpWatchUnits: herbs ? triggers : benchmark.scenario.mpWatchUnits,
    ownUnits: [input.unit, ...benchmark.scenario.ownUnits] };
  const bytes = new TextEncoder().encode(JSON.stringify(scenario));
  const address = engine.reserve(bytes.length);
  new Uint8Array(engine.memory.buffer, address, bytes.length).set(bytes);
  const status = engine.setup();
  if (status !== 0) return { error: status <= -100 ? "Equipment stats differ from the displayed build" : "Unsupported equipment setup" };
  const sample = { n: 0, sum: 0, squares: 0, best: 0, wins: 0, unresolved: 0 };
  for (let i = start; i < end; i++) {
    const [a, b] = benchmark.seeds[i];
    const raw = engine.fight(a, b);
    if (raw < 0n) throw Error("Engine could not finish this fight");
    const verdict = Number((raw >> 24n) & 255n);
    const earned = Number(raw & 16777215n) - 1;
    sample.n++;
    if (!verdict || earned < 0) { sample.unresolved++; continue; }
    if (verdict === 1) sample.wins++;
    sample.sum += earned;
    sample.squares += earned * earned;
    sample.best = Math.max(sample.best, earned);
  }
  return { sample };
}
self.onmessage = async ({ data }: MessageEvent<TrialRequest>) => {
  try {
    const engine = await (loading ??= load());
    self.postMessage(runSample(engine, data));
  } catch {
    self.postMessage({ fatal: true, error: "Local comparison unavailable. Check your connection and retry." });
  }
};
