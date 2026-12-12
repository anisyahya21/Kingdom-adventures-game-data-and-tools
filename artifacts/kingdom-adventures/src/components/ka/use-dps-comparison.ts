import { capture, checkpoint, checkpoints as rounds, lookupResearch, scenarioKey, share, type ResearchEntry } from "@/lib/optimizer-research";
import { axes } from "@/lib/dps-coverage";
import { comparisonWorkers } from "@/lib/dps-comparison-policy";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SharedLoadoutData } from "@/lib/battle-legality";
import type { PlayerProfile } from "@/lib/player-profile";
import type { ProfileGoalBuild } from "@/lib/profile-loadout-goal-planner";
import { combine, prepareEquipment, type EquipmentInput, type Sample, type TrialResponse } from "@/lib/dps-comparison";

type Row = { dedupeFingerprint: string; build: ProfileGoalBuild };
type Result = { sample?: Sample; error?: string };
type Progress = { key: string; results: Map<string, Result>; round: number; goal: number; done: number; total: number; rate?: number; reused?: number; checking?: boolean; error?: string };
const empty = new Map<string, Result>();


export function useDpsComparison(rows: Row[], encounter: number | undefined, profile: PlayerProfile | null,
  shared: SharedLoadoutData | null | undefined, busy: boolean, herbs = 0) {
  // A refresh of survey data or hosted evidence must not restart a local comparison.
  const key = useMemo(() => busy || !profile || !shared || encounter == null || !rows.length ? "" :
    JSON.stringify([encounter, herbs, rows.map(r => r.dedupeFingerprint).sort()]), [busy, profile, shared, encounter, herbs, rows]);
  const [settings, setSettings] = useState({ key: "", limit: 32, paused: false, retry: 0 });
  const [progress, setProgress] = useState<Progress>();
  const limit = settings.key === key ? settings.limit : 32;
  const paused = settings.key === key && settings.paused;
  const cache = useRef({ key: "", research: new Map<string,ResearchEntry>(), scenario: "", samples: new Map<string, Result>(), inputs: new Map<string, EquipmentInput>() });
  const published = useRef<Progress | undefined>(undefined);
  const latest = useRef({ rows, profile, shared, encounter });
  useEffect(() => { latest.current = { rows, profile, shared, encounter }; }, [rows, profile, shared, encounter]);
  useEffect(() => {
    if (cache.current.key !== key) {
      cache.current = { key, research: new Map<string,ResearchEntry>(), scenario: "", samples: new Map(), inputs: new Map() };
      published.current = undefined;
      setProgress(undefined);
    }
    if (!key || paused) return;
    const { rows, profile, shared, encounter } = latest.current;
    if (!profile || !shared || encounter == null) return;
    const session = cache.current;
    const { samples, inputs, research } = session;
    const workers: Worker[] = [];
    let cancelled = false;
    let last = 0, snapshot = 0, fights = 0;
    const started = performance.now();
    let current: Progress = { key, results: empty, round: 0, goal: 4, done: 0, total: rows.length };
    if (published.current) current = { ...published.current };
    function update(force = false) {
      if (!cancelled && (force || performance.now() - last >= 250)) {
        const elapsed = (performance.now() - started) / 1000;
        if (elapsed >= 3 && fights >= 24) current.rate = fights / elapsed;
        // Only the opening round has no prior complete ranking. Publish equal-size samples together.
        if (!current.round && current.done && (!snapshot || force || performance.now() - snapshot > (rows.length <= 250 ? 750 : 3000))) {
          current.results = new Map(samples);
          snapshot = performance.now();
        }
        setProgress({ ...current });
        last = performance.now();
      }
    }
    function shutdown() {
      cancelled = true;
      for (const w of workers) w.terminate();
    }
    async function run() {
      if (!session.scenario && !current.round) {
        current.checking = true;
        update(true);
        try {
          const scenario = await scenarioKey(encounter!, herbs);
          for (let i=0; i<rows.length; i++) {
            if (cancelled) return;
            const { build, dedupeFingerprint: id } = rows[i];
            if (!inputs.has(id)) {
              try { inputs.set(id, prepareEquipment(build, profile!, shared!, encounter!)); }
              catch { samples.set(id, {error:"Could not verify this loadout"}); }
            }
            if (i%64===63) await new Promise(resolve=>setTimeout(resolve,0));
          }
          await lookupResearch(scenario, inputs, research, ()=>cancelled);
          if(cancelled) return;
          session.scenario = scenario;
        } catch { /* Local simulation remains available offline. */ }
        if(cancelled) return;
        current.checking = false;
      }
      const count = comparisonWorkers(rows.length, navigator.hardwareConcurrency || 2,
        (navigator as Navigator & { deviceMemory?: number }).deviceMemory);

      for (const goal of rounds) {
        if (goal > limit || cancelled) break;
        if (goal <= current.round) continue;
        let next = 0;
        current.goal = goal;
        current.done = 0;
        let reused = 0;
        for (const {dedupeFingerprint:id} of rows) {
          const cached=checkpoint(research.get(id),goal);
          const previous=samples.get(id);
          if(cached && !previous?.error && (previous?.sample?.n??0)<goal) {
            samples.set(id,{sample:cached});
          }
          if ((research.get(id)?.shared??0) >= (rounds.indexOf(goal)+1)*4) reused++;
        }
        current.reused = reused;
        const pending = rows.filter(r => {
          const prev = samples.get(r.dedupeFingerprint);
          return !prev?.error && (prev?.sample?.n ?? 0) < goal;
        });
        current.done = rows.length - pending.length;
        update(true);
        while (workers.length < Math.min(pending.length,count))
          workers.push(new Worker(new URL("../../workers/dps-comparison.worker.ts", import.meta.url), { type: "module" }));
        await Promise.all(workers.map(async worker => {
          while (!cancelled && next < pending.length) {
            const { build, dedupeFingerprint: id } = pending[next++];
            const prev = samples.get(id)?.sample;
            let input = inputs.get(id);
            if (!input) {
              try {
                input = prepareEquipment(build, profile!, shared!, encounter!);
                inputs.set(id, input);
              } catch {
                samples.set(id, { error: "Could not verify this loadout" });
                current.done++; update();
                continue;
              }
            }
            const result = await new Promise<TrialResponse>((resolve, reject) => {
              worker.onmessage = event => resolve(event.data);
              worker.onerror = () => reject(Error("Comparison worker unavailable"));
              worker.onmessageerror = () => reject(Error("Invalid comparison response"));
              worker.postMessage({ input, encounter, herbs, start: prev?.n ?? 0, end: goal });
            });
            if (cancelled) return;
            if (result.fatal) throw Error(result.error);
            fights += result.sample?.n ?? 0;
            samples.set(id, result.sample ? { sample: combine(prev, result.sample) } : { error: result.error });
            const sample = samples.get(id)?.sample;
            if(sample) capture(research.get(id),sample);
            current.done++; update();
          }
        }));
        if (cancelled) return;
        // Replace the entire ranking together after each round.
        current.results = new Map(samples);
        current.round = goal;
        if (goal===limit && session.scenario) {
          const byId=new Map(rows.map(r=>[r.dedupeFingerprint,r.build.stats]));
          void share(session.scenario,research,id=>axes.map(axis=>byId.get(id)![axis])).catch(()=>{});
        }
        published.current = { ...current };
        update(true);
      }
    }
    run().catch(() => {
      current.error = "Unable to run local battles. Check your connection and retry.";
      update(true);
    }).finally(shutdown);
    return shutdown;
  }, [key, herbs, paused, limit, settings.retry]);
  const state = progress?.key === key ? progress : undefined;
  const complete = state?.round === limit && state.done === rows.length;
  const change = (newLimit: number, stop: boolean) => setSettings(s => ({ key, limit: newLimit, paused: stop, retry: s.retry + 1 }));
  return { active: !!key, results: state?.results ?? empty, state, paused, complete, limit, herbs,
    pause: () => change(limit, true), resume: () => change(limit, false), extend: () => change(limit === 32 ? 128 : 512, false) };
}
