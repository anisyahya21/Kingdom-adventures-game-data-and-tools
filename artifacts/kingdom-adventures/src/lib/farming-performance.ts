import type { Sample } from "./dps-comparison";

type Entry = { dedupeFingerprint: string; build: { addedLevels: number } };
type Result = { sample?: Sample; error?: string };

// Only completed, common seed batches count. Keep the 4/16 fight previews
// sortable, but wait for the full initial comparison before assigning ranks.
export function rankFarmingPerformance<T extends Entry>(
  rows: T[],
  results: ReadonlyMap<string, Result>,
  round: number,
  clear: boolean,
) {
  function score(row: T) {
    const result = results.get(row.dedupeFingerprint);
    const s = result?.sample;
    return s &&
      !result?.error &&
      !s.unresolved &&
      s.n === (round || 4) &&
      Number.isFinite(s.sum) &&
      Number.isInteger(s.wins)
      ? s
      : undefined;
  }
  // With the same denominator, integer totals compare averages exactly.
  const order = (x: Sample, y: Sample) =>
    (clear ? y.wins - x.wins : 0) || y.sum - x.sum;
  const sorted = rows
    .map((row) => ({ row, sample: score(row) }))
    .sort((a, b) => {
      if (!a.sample || !b.sample) return Number(!a.sample) - Number(!b.sample);
      return (
        order(a.sample, b.sample) ||
        a.row.build.addedLevels - b.row.build.addedLevels ||
        a.row.dedupeFingerprint.localeCompare(b.row.dedupeFingerprint)
      );
    });
  let rank = 0;
  return sorted.map(({ row, sample }, i) => {
    const prev = sorted[i - 1]?.sample,
      next = sorted[i + 1]?.sample;
    const same = !!(sample && prev && order(prev, sample) === 0);
    if (!same) rank = i + 1;
    return {
      ...row,
      performanceRank: sample && round >= 32 ? rank : null,
      tied: same || !!(sample && next && order(sample, next) === 0),
    };
  });
}
