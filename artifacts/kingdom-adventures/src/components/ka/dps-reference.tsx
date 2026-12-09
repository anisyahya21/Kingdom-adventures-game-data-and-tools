import { useEffect, useState } from "react";
import { axes, dpsReference, validCoverage, type DpsCoverage } from "@/lib/dps-coverage";

export function useDpsCoverage(encounter?: number) {
  const [data, setData] = useState<DpsCoverage | null>(null);
  useEffect(() => {
    if (encounter == null) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}dps-coverage/${encounter}.json`,
          { signal: controller.signal, cache: "no-cache" });
        if (!response.ok) return;
        const result = await response.json();
        if (!controller.signal.aborted && validCoverage(result, encounter)) setData(result);
      } catch { /* The equipment solver works offline without the reference data. */ }
    };
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 15 * 60 * 1000);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [encounter]);
  return data?.encounter === encounter ? data : null;
}

export function DpsReference({ data, encounter, stats }: {
  data: DpsCoverage | null; encounter?: number; stats: Record<string, number>;
}) {
  const match = data && data.encounter === encounter && dpsReference(data, stats);
  if (!match || !data) return <p className="text-xs text-muted-foreground">No DPS estimate available</p>;
  const { row, exact, estimate } = match;
  const mean = row[8].toFixed(2);
  return <div className="min-w-40 space-y-1 text-xs tabular-nums">
    {estimate != null && <div>
      <p className="font-semibold text-foreground">Est. {estimate.toFixed(1)} chests per fight</p>
      <p>Mean error {data.mae?.toFixed(1)} chests across {data.test} held-out builds</p>
    </div>}
    <details>
      <summary className="cursor-pointer">
        <span className="font-medium text-foreground">{exact ? "All 7 stats match" : "Different build"} · {mean} avg</span>
        <span className="block text-muted-foreground">{row[7].toLocaleString()} fights · fixed team</span>
      </summary>
      <p className="mt-1 max-w-xs leading-relaxed">{[4,5,6,3,0,1,2].map(i => axes[i].toUpperCase() + " " + row[i].toLocaleString()).join(" · ")}</p>
      <p className="mt-1 max-w-xs text-muted-foreground">{exact
        ? "Your DPS stats match this test. Equipment effects and teammates can change rewards."
        : "Closest tested reference by relative distance across seven stats. This average applies only to the reference."}</p>
    </details>
  </div>;
}
