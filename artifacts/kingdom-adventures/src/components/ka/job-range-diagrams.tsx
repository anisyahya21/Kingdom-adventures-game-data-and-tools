import { getJobRangeValue, JOB_RANGE_LABELS } from "@/game-data/job-profile";
import { getRangeReach, getRangeTileCount } from "@/game-data/range-footprint";

export function JobRangeDiagrams({ jobName, rank, ranks, onRankChange, compact = false }: { compact?: boolean; jobName: string; rank: string; ranks: string[]; onRankChange: (rank: string) => void }) {
  const identicalAcrossRanks = ranks.length > 1 && new Set(ranks.map(r =>
    JSON.stringify(JOB_RANGE_LABELS.map(({ index }) => getJobRangeValue(jobName, r, index)))
  )).size === 1;
  // Fit the selected rank's largest footprint with one tile of breathing room.
  // Every panel uses this same extent so their coverage stays comparable.
  const extent = Math.max(0, ...JOB_RANGE_LABELS.map(({ index }) => {
    const value = getJobRangeValue(jobName, rank, index);
    return value === null ? 0 : getRangeReach(value, index);
  })) + 1;
  const unit = 8;
  const size = extent * 2 + 1;
  const board = size * unit;
  const centre = board / 2;
  const position = (n: number) => (n + extent) * unit;
  const cells = Array.from({ length: size * size }, (_, i) => ({ x: i % size - extent, y: Math.floor(i / size) - extent }));
  const boundary = (reach: number) => cells.filter(({ x, y }) => Math.abs(x) + Math.abs(y) <= reach).flatMap(({ x, y }) => {
    const px = position(x), py = position(y);
    return [Math.abs(x) + Math.abs(y - 1) > reach ? `M${px},${py}h${unit}` : "",
      Math.abs(x + 1) + Math.abs(y) > reach ? `M${px + unit},${py}v${unit}` : "",
      Math.abs(x) + Math.abs(y + 1) > reach ? `M${px},${py + unit}h${unit}` : "",
      Math.abs(x - 1) + Math.abs(y) > reach ? `M${px},${py}v${unit}` : ""];
  }).join(" ");
  return <section className={compact ? "min-w-0 rounded-xl border border-border bg-card px-3 py-2" : "mb-4 rounded-xl border border-border bg-card p-4"} aria-label="Job action ranges">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className={compact ? "text-xs font-semibold text-muted-foreground" : "font-semibold"}>Action ranges <span className={`${compact ? "text-xs" : "text-sm"} font-normal text-muted-foreground`}>{compact ? identicalAcrossRanks ? "· All ranks" : `· ${rank} rank` : `· ${jobName}`}</span></h3>
      {!compact && <label className="flex items-center gap-2 text-sm">Rank<select aria-label="Action range rank" className="rounded-md border bg-background px-2 py-1" value={rank} onChange={(event) => onRankChange(event.target.value)}>{ranks.map(value => <option key={value}>{value}</option>)}</select></label>}
    </div>
    <div className={compact ? "mt-2 grid grid-cols-3 gap-2" : "mt-3 flex flex-wrap gap-3"}>
      {JOB_RANGE_LABELS.map(({ label, index }) => {
        const value = getJobRangeValue(jobName, rank, index);
        const reach = value === null ? -1 : getRangeReach(value, index);
        return <figure key={index} className={compact ? "min-w-0 rounded-md border border-border bg-background/30 p-1.5" : "w-48 max-w-full rounded-lg border border-border bg-background/40 p-3"}>
          <figcaption className={compact ? "flex h-6 items-start justify-between gap-1 text-[10px] font-medium leading-tight" : "flex items-center justify-between gap-2 text-xs font-semibold"}>{label}<span>{value ?? "Unknown"}</span></figcaption>
          <svg viewBox={`-3 -3 ${board + 6} ${board + 6}`} width={160} height={160}
            className={compact ? "mx-auto my-1 block h-auto w-24 max-w-full" : "mx-auto my-2 block h-40 w-40 max-w-full"} role="img" aria-label={`${jobName}, ${rank} rank, ${label}: ${value === null ? 'unknown' : `range ${value}, ${getRangeTileCount(reach)} tiles`}. Same grid and tile size as the other ranges.`}>
            {cells.map(({ x, y }) => <rect key={`${x},${y}`} x={position(x)} y={position(y)} width={unit} height={unit}
              className={`${Math.abs(x) + Math.abs(y) <= reach ? "fill-sky-500/25" : "fill-muted/10"} stroke-border/50`} strokeWidth="0.5" />)}
            {reach >= 0 && <path d={boundary(reach)} className="stroke-sky-700 dark:stroke-sky-300" fill="none" strokeWidth="1.3" />}
            <circle cx={centre} cy={centre} r="2" className="fill-foreground" />
          </svg>
          <p className={compact ? "text-center text-[10px] text-muted-foreground" : "text-center text-xs text-muted-foreground"}>{value === null ? 'No data for this rank' : <><strong className="text-foreground">{getRangeTileCount(reach)}</strong> tiles{!compact && <> · {rank} rank</>}</>}</p>
        </figure>;
      })}
    </div>
    {!compact && <p className="mt-2 text-xs text-muted-foreground">Same grid area and tile size in every diagram. The dot marks the resident; counts include the centre.</p>}
  </section>;
}
