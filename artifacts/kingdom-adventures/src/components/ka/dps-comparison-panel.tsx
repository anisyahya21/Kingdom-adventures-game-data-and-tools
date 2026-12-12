import { Button } from "@/components/ui/button";
import { mean, standardError, type Sample } from "@/lib/dps-comparison";
import type { useDpsComparison } from "./use-dps-comparison";

export function ComparisonProgress({ comparison, count, clearGoal, requestedHerbs }: { comparison: ReturnType<typeof useDpsComparison>; count: number; clearGoal: boolean; requestedHerbs: number }) {
  const { state, complete, paused, limit, herbs } = comparison;
  if (!comparison.active) return null;
  const done = state?.done ?? 0;
  const goal = state?.goal ?? 4;
  const measured = [...comparison.results.values()].filter(r => mean(r.sample) != null).length;
  return <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-semibold">{measured ? (clearGoal ? "Highest win rate first" : "Highest average chests first") : complete ? "No conclusive results" : "Comparing your equipment"}</p>
      {complete ? limit < 512 && <Button variant="outline" size="sm" onClick={comparison.extend}>Test {limit === 32 ? 128 : 512} fights each</Button>
        : <Button variant="outline" size="sm" onClick={paused || state?.error ? comparison.resume : comparison.pause}>{state?.error ? "Retry" : paused ? "Resume" : "Pause"}</Button>}
    </div>
    <p role="status" className="text-xs tabular-nums">{state?.error || (complete
      ? measured.toLocaleString() + " of " + count.toLocaleString() + " builds scored · " + limit + " fights each"
      : (paused ? "Paused · " : "") + done + " / " + count + " builds tested at " + goal + " fights each · target " + limit + " per build")}</p>
    {!complete && <progress aria-label="Builds tested this round" className="block h-2 w-full accent-primary" max={count} value={done} />}
    {!complete && <p className="text-xs">{state?.round
      ? `Ranking based on the last completed round of ${state.round} fights per build.`
      : "Builds are unranked until the first round finishes."}</p>}
    <p className="text-xs leading-relaxed text-muted-foreground">Battles run on this device with the same seeds, fixed research supports and continuous healer MP. {herbs
      ? `Up to ${herbs} Holy Herb${herbs === 1 ? "" : "s"} per fight when DPS MP drops to 3% or less. No recovery potions.`
      : "No consumables."} {complete && "Close averages can change with more fights."}</p>
    {requestedHerbs > herbs && <p className="text-xs">The comparison engine supports up to {herbs} Holy Herbs. Your simulator limit is {requestedHerbs}.</p>}
  </div>;
}

export function ChestResult({ sample, error }: { sample?: Sample; error?: string }) {
  const average = mean(sample);
  if (!sample || average == null) return <p className="text-sm text-muted-foreground">{error ||
    ("Inconclusive · " + sample?.unresolved + " of " + sample?.n + " fights unfinished")}</p>;
  const se = standardError(sample);
  return <div className="rounded-lg bg-muted/40 px-3 py-2 tabular-nums">
    <p className="font-semibold">{average.toFixed(2)} chests per fight</p>
    <p className="text-xs text-muted-foreground">{sample.n < 32 ? "Early result · " : ""}{sample.n} fights · {sample.wins} wins · Best {sample.best}</p>
    {sample.n >= 32 && se > 0 && <p className="text-xs text-muted-foreground">Standard error {se.toFixed(2)} chests</p>}
  </div>;
}
